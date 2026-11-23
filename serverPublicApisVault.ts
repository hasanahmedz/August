import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { PublicApiCredentialMode } from './src/types/publicApis.ts';

export interface StoredVaultCredential {
  apiId: string;
  credentialMode: PublicApiCredentialMode;
  paramName: string;
  secretValue?: string;
  username?: string;
  password?: string;
  customHeaders?: Record<string, string>;
  oauthTokenUrl?: string;
  updatedAt: string;
}

interface EncryptedVaultDisk {
  version: 1;
  entries: Record<
    string,
    {
      iv: string;
      authTag: string;
      ciphertext: string;
      credentialMode: PublicApiCredentialMode;
      paramName: string;
      hint: string;
      updatedAt: string;
    }
  >;
}

export class PublicApisServerVault {
  private readonly vaultPath: string;
  private readonly masterKeyPath: string;
  private readonly dataDir: string;
  private cachedKey: Buffer | null = null;
  private diskState: EncryptedVaultDisk = { version: 1, entries: {} };

  constructor(baseDir: string) {
    this.dataDir = path.join(baseDir, '.jarvis-data');
    this.vaultPath = path.join(this.dataDir, 'public-apis-vault.enc.json');
    this.masterKeyPath = path.join(this.dataDir, '.vault-master.key');
    this.load();
  }

  private getMasterKey(): Buffer {
    if (this.cachedKey) return this.cachedKey;
    const envSecret = String(process.env.AUGUST_VAULT_SECRET || '').trim();
    if (envSecret) {
      this.cachedKey = crypto.createHash('sha256').update(envSecret).digest();
      return this.cachedKey;
    }
    fs.mkdirSync(this.dataDir, { recursive: true });
    if (fs.existsSync(this.masterKeyPath)) {
      const hex = fs.readFileSync(this.masterKeyPath, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        this.cachedKey = Buffer.from(hex, 'hex');
        return this.cachedKey;
      }
    }
    const generated = crypto.randomBytes(32);
    fs.writeFileSync(this.masterKeyPath, generated.toString('hex'), {
      encoding: 'utf8',
      mode: 0o600,
    });
    this.cachedKey = generated;
    return generated;
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.vaultPath)) return;
      const parsed = JSON.parse(
        fs.readFileSync(this.vaultPath, 'utf8')
      ) as Partial<EncryptedVaultDisk>;
      if (parsed && parsed.entries && typeof parsed.entries === 'object') {
        this.diskState = {
          version: 1,
          entries: parsed.entries,
        };
      }
    } catch {
      this.diskState = { version: 1, entries: {} };
    }
  }

  private save(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmp = `${this.vaultPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.diskState, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tmp, this.vaultPath);
  }

  private buildHint(cred: Omit<StoredVaultCredential, 'updatedAt'>): string {
    const raw =
      cred.secretValue ||
      cred.password ||
      Object.values(cred.customHeaders || {})[0] ||
      '';
    if (!raw) return 'configured';
    if (raw.length <= 4) return '••••';
    return `••••${raw.slice(-4)}`;
  }

  public setCredential(
    cred: Omit<StoredVaultCredential, 'updatedAt'>
  ): {
    hasCredentials: true;
    credentialMode: PublicApiCredentialMode;
    paramName: string;
    hint: string;
    updatedAt: string;
  } {
    const key = this.getMasterKey();
    const iv = crypto.randomBytes(12);
    const updatedAt = new Date().toISOString();
    const fullPayload: StoredVaultCredential = { ...cred, updatedAt };
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([
      cipher.update(JSON.stringify(fullPayload), 'utf8'),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();
    const hint = this.buildHint(cred);

    this.diskState.entries[cred.apiId] = {
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
      ciphertext: enc.toString('base64'),
      credentialMode: cred.credentialMode,
      paramName: cred.paramName,
      hint,
      updatedAt,
    };
    this.save();

    return {
      hasCredentials: true,
      credentialMode: cred.credentialMode,
      paramName: cred.paramName,
      hint,
      updatedAt,
    };
  }

  public deleteCredential(apiId: string): boolean {
    if (!this.diskState.entries[apiId]) return false;
    delete this.diskState.entries[apiId];
    this.save();
    return true;
  }

  /**
   * Returns safe metadata ONLY (never plaintext secrets) for frontend inspection.
   */
  public getPublicMeta(
    apiId: string,
    envVarHint?: string
  ): {
    hasCredentials: boolean;
    credentialMode?: PublicApiCredentialMode;
    paramName?: string;
    hint?: string;
    envConfigured: boolean;
    updatedAt?: string;
  } {
    const envVal = envVarHint ? String(process.env[envVarHint] || '').trim() : '';
    const envConfigured = Boolean(envVal);
    const rec = this.diskState.entries[apiId];
    if (rec) {
      return {
        hasCredentials: true,
        credentialMode: rec.credentialMode,
        paramName: rec.paramName,
        hint: rec.hint,
        envConfigured,
        updatedAt: rec.updatedAt,
      };
    }
    if (envConfigured && envVarHint) {
      return {
        hasCredentials: true,
        hint: `env:${envVarHint}`,
        envConfigured: true,
      };
    }
    return {
      hasCredentials: false,
      envConfigured: false,
    };
  }

  /**
   * Server-only decryption for injecting credentials into outbound Universal Connector requests.
   */
  public resolveSecretForServerCall(
    apiId: string,
    fallbackMode: PublicApiCredentialMode,
    fallbackParam: string,
    envVarHint?: string
  ): StoredVaultCredential | null {
    const rec = this.diskState.entries[apiId];
    if (rec) {
      try {
        const key = this.getMasterKey();
        const decipher = crypto.createDecipheriv(
          'aes-256-gcm',
          key,
          Buffer.from(rec.iv, 'base64')
        );
        decipher.setAuthTag(Buffer.from(rec.authTag, 'base64'));
        const plain = Buffer.concat([
          decipher.update(Buffer.from(rec.ciphertext, 'base64')),
          decipher.final(),
        ]).toString('utf8');
        return JSON.parse(plain) as StoredVaultCredential;
      } catch {
        return null;
      }
    }

    if (envVarHint) {
      const envVal = String(process.env[envVarHint] || '').trim();
      if (envVal) {
        return {
          apiId,
          credentialMode: fallbackMode,
          paramName: fallbackParam,
          secretValue: envVal,
          updatedAt: new Date().toISOString(),
        };
      }
    }
    return null;
  }

  public countConfigured(): number {
    return Object.keys(this.diskState.entries).length;
  }
}
