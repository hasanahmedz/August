import type {
  PublicApiAdapterProfile,
  PublicApiFreeTierStatus,
  PublicApiSnapshotEntry,
} from './src/types/publicApis.ts';

interface ProviderOverrideSpec {
  matchName?: RegExp;
  matchHost?: RegExp;
  baseEndpoint: string;
  testPath: string;
  protocol?: PublicApiAdapterProfile['protocol'];
  supportedMethods?: PublicApiAdapterProfile['supportedMethods'];
  defaultMethod?: PublicApiAdapterProfile['defaultMethod'];
  defaultQueryParams?: Record<string, string>;
  defaultHeaders?: Record<string, string>;
  sampleGraphqlQuery?: string;
  pagination?: PublicApiAdapterProfile['pagination'];
  supportsWebhooks?: boolean;
  responseFormat?: PublicApiAdapterProfile['responseFormat'];
  credentialParamName?: string;
  credentialMode?:
    | 'apiKey_header'
    | 'apiKey_query'
    | 'bearer'
    | 'basic'
    | 'oauth2_token'
    | 'custom_headers';
  envVarHint?: string;
  freeTierStatus?: PublicApiFreeTierStatus;
  paidTierSuspected?: boolean;
  queryParamMapping?: string;
  notes?: string;
}

const PROVIDER_OVERRIDES: ProviderOverrideSpec[] = [
  // ==========================================
  // APILayer Featured APIs (All 11 Entries)
  // ==========================================
  {
    matchName: /^IPstack$/i,
    baseEndpoint: 'http://api.ipstack.com',
    testPath: '/134.201.250.155',
    credentialMode: 'apiKey_query',
    credentialParamName: 'access_key',
    envVarHint: 'IPSTACK_API_KEY',
    freeTierStatus: 'freemium',
    paidTierSuspected: true,
    responseFormat: 'json',
    notes: 'APILayer Featured IP Geolocation API (requires access_key)',
  },
  {
    matchName: /^Marketstack$/i,
    baseEndpoint: 'http://api.marketstack.com/v1',
    testPath: '/eod?symbols=AAPL&limit=2',
    credentialMode: 'apiKey_query',
    credentialParamName: 'access_key',
    envVarHint: 'MARKETSTACK_API_KEY',
    freeTierStatus: 'freemium',
    paidTierSuspected: true,
    pagination: 'offset',
    responseFormat: 'json',
    notes: 'APILayer Featured Stock Market Data API (requires access_key)',
  },
  {
    matchName: /^Weatherstack$/i,
    baseEndpoint: 'http://api.weatherstack.com',
    testPath: '/current?query=Dhaka',
    credentialMode: 'apiKey_query',
    credentialParamName: 'access_key',
    envVarHint: 'WEATHERSTACK_API_KEY',
    freeTierStatus: 'freemium',
    paidTierSuspected: true,
    responseFormat: 'json',
    notes: 'APILayer Featured Global Weather API (requires access_key)',
  },
  {
    matchName: /^Numverify$/i,
    baseEndpoint: 'http://apilayer.net/api',
    testPath: '/validate?number=14158586273',
    credentialMode: 'apiKey_query',
    credentialParamName: 'access_key',
    envVarHint: 'NUMVERIFY_API_KEY',
    freeTierStatus: 'freemium',
    paidTierSuspected: true,
    responseFormat: 'json',
    notes: 'APILayer Featured Phone Validation API (requires access_key)',
  },
  {
    matchName: /^Fixer$/i,
    baseEndpoint: 'http://data.fixer.io/api',
    testPath: '/latest',
    credentialMode: 'apiKey_query',
    credentialParamName: 'access_key',
    envVarHint: 'FIXER_API_KEY',
    freeTierStatus: 'freemium',
    paidTierSuspected: true,
    responseFormat: 'json',
    notes: 'APILayer Featured Foreign Exchange Rates API (requires access_key)',
  },
  {
    matchName: /^(?:apilayer\s+)?Aviationstack$/i,
    baseEndpoint: 'http://api.aviationstack.com/v1',
    testPath: '/flights?limit=3',
    credentialMode: 'apiKey_query',
    credentialParamName: 'access_key',
    envVarHint: 'AVIATIONSTACK_API_KEY',
    freeTierStatus: 'freemium',
    paidTierSuspected: true,
    pagination: 'offset',
    responseFormat: 'json',
    notes: 'APILayer Featured Aviation & Flight Tracking API',
  },
  {
    matchName: /^Zenserp$/i,
    baseEndpoint: 'https://app.zenserp.com/api/v2',
    testPath: '/search?q=public+apis',
    credentialMode: 'apiKey_header',
    credentialParamName: 'apikey',
    envVarHint: 'ZENSERP_API_KEY',
    freeTierStatus: 'freemium',
    paidTierSuspected: true,
    responseFormat: 'json',
    notes: 'APILayer Featured Google Search SERP API (requires apikey header)',
  },
  {
    matchName: /^Filestack$/i,
    baseEndpoint: 'https://www.filestackapi.com/api',
    testPath: '/store/S3',
    supportedMethods: ['POST', 'GET'],
    credentialMode: 'apiKey_query',
    credentialParamName: 'key',
    envVarHint: 'FILESTACK_API_KEY',
    freeTierStatus: 'freemium',
    paidTierSuspected: true,
    supportsWebhooks: true,
    responseFormat: 'json',
    notes: 'APILayer Featured File Upload & CDN Delivery API',
  },
  {
    matchName: /^Screenshotlayer$/i,
    baseEndpoint: 'http://api.screenshotlayer.com/api',
    testPath: '/capture?url=https://example.com',
    credentialMode: 'apiKey_query',
    credentialParamName: 'access_key',
    envVarHint: 'SCREENSHOTLAYER_API_KEY',
    freeTierStatus: 'freemium',
    paidTierSuspected: true,
    responseFormat: 'text',
    notes: 'APILayer Featured Website Screenshot Capture API (requires access_key)',
  },
  {
    matchName: /^Exchangerate[\s.]Host$/i,
    baseEndpoint: 'https://api.exchangerate.host',
    testPath: '/live?currencies=EUR,GBP,BDT',
    credentialMode: 'apiKey_query',
    credentialParamName: 'access_key',
    envVarHint: 'EXCHANGERATE_HOST_API_KEY',
    freeTierStatus: 'freemium',
    paidTierSuspected: true,
    responseFormat: 'json',
    notes: 'APILayer Exchangerate.host API (requires access_key)',
  },
  {
    matchName: /^Mailboxlayer$/i,
    baseEndpoint: 'http://apilayer.net/api',
    testPath: '/check?email=support@apilayer.com',
    credentialMode: 'apiKey_query',
    credentialParamName: 'access_key',
    envVarHint: 'MAILBOXLAYER_API_KEY',
    freeTierStatus: 'freemium',
    paidTierSuspected: true,
    responseFormat: 'json',
    notes: 'APILayer Featured Email Validation API (requires access_key)',
  },

  // ==========================================
  // Animals (Including Distinct Same-Name URLs)
  // ==========================================
  {
    matchHost: /catfact\.ninja/i,
    baseEndpoint: 'https://catfact.ninja',
    testPath: '/fact',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
    notes: 'Cat Facts JSON endpoint (catfact.ninja)',
  },
  {
    matchHost: /alexwohlbruck\.github\.io\/cat-facts/i,
    baseEndpoint: 'https://cat-fact.herokuapp.com',
    testPath: '/facts/random',
    responseFormat: 'json',
    notes: 'Cat Facts Herokuapp endpoint (alexwohlbruck)',
  },
  {
    matchHost: /kinduff\.github\.io\/dog-api/i,
    baseEndpoint: 'https://dogapi.dog/api/v2',
    testPath: '/facts?limit=2',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchHost: /dukengn\.github\.io\/Dog-facts-API/i,
    baseEndpoint: 'https://dukengn.github.io/Dog-facts-API',
    testPath: '',
    responseFormat: 'html_docs',
  },
  {
    matchName: /^Dogs$/i,
    baseEndpoint: 'https://dog.ceo/api',
    testPath: '/breeds/image/random',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^MeowFacts$/i,
    baseEndpoint: 'https://meowfacts.herokuapp.com',
    testPath: '/?count=2',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^RandomDog$/i,
    baseEndpoint: 'https://random.dog',
    testPath: '/woof.json',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^RandomDuck$/i,
    baseEndpoint: 'https://random-d.uk/api/v2',
    testPath: '/random',
    responseFormat: 'json',
  },
  {
    matchName: /^RandomFox$/i,
    baseEndpoint: 'https://randomfox.ca',
    testPath: '/floof/',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^Shibe\.Online$/i,
    baseEndpoint: 'https://shibe.online/api',
    testPath: '/shibes?count=2',
    responseFormat: 'json',
  },
  // Anime
  {
    matchName: /^AniList$/i,
    baseEndpoint: 'https://graphql.anilist.co',
    testPath: '',
    protocol: 'graphql',
    defaultMethod: 'POST',
    supportedMethods: ['POST'],
    sampleGraphqlQuery:
      'query { Page(perPage: 3) { media(type: ANIME, sort: TRENDING_DESC) { id title { romaji english } averageScore } } }',
    responseFormat: 'json',
    notes: 'GraphQL Anime & Manga endpoint',
  },
  {
    matchName: /^Jikan$/i,
    baseEndpoint: 'https://api.jikan.moe/v4',
    testPath: '/top/anime?limit=3',
    pagination: 'page',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
    queryParamMapping: 'q=<search>',
  },
  {
    matchName: /^Studio Ghibli$/i,
    baseEndpoint: 'https://ghibliapi.vercel.app',
    testPath: '/films?limit=3',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^Waifu\.pics$/i,
    baseEndpoint: 'https://api.waifu.pics',
    testPath: '/sfw/wave',
    responseFormat: 'json',
  },
  // Books
  {
    matchName: /^Open Library$/i,
    baseEndpoint: 'https://openlibrary.org',
    testPath: '/search.json?q=artificial+intelligence&limit=5',
    pagination: 'page',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
    queryParamMapping: 'q=<topic_or_book>',
  },
  {
    matchName: /^Gutendex$/i,
    baseEndpoint: 'https://gutendex.com',
    testPath: '/books?search=sherlock',
    pagination: 'next_url',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
    queryParamMapping: 'search=<title_or_author>',
  },
  // Art & Design
  {
    matchName: /^Art Institute of Chicago$/i,
    baseEndpoint: 'https://api.artic.edu/api/v1',
    testPath: '/artworks?limit=3',
    pagination: 'page',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
    queryParamMapping: 'q=<artwork>',
  },
  {
    matchName: /^Metropolitan Museum of Art$/i,
    baseEndpoint: 'https://collectionapi.metmuseum.org/public/collection/v1',
    testPath: '/search?q=sunflowers',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  // Cryptocurrency & Currency Exchange
  {
    matchName: /^CoinGecko$/i,
    baseEndpoint: 'https://api.coingecko.com/api/v3',
    testPath: '/simple/price?ids=bitcoin,ethereum&vs_currencies=usd',
    responseFormat: 'json',
    freeTierStatus: 'freemium',
    notes: 'Live crypto prices without key on free tier (rate-limited)',
  },
  {
    matchName: /^CoinCap$/i,
    baseEndpoint: 'https://api.coincap.io/v2',
    testPath: '/assets?limit=5',
    pagination: 'offset',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^Currency-api$/i,
    baseEndpoint: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1',
    testPath: '/currencies/usd.json',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
    notes: 'Free No-Auth USD -> BDT and 200+ world currency rates via jsDelivr CDN',
  },
  {
    matchName: /^VATComply\.com$/i,
    baseEndpoint: 'https://api.vatcomply.com',
    testPath: '/rates?base=USD',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^ExchangeRate-API$/i,
    baseEndpoint: 'https://open.er-api.com/v6',
    testPath: '/latest/USD',
    responseFormat: 'json',
    freeTierStatus: 'freemium',
    notes: 'Supports USD -> BDT and 160+ world currencies via open.er-api.com',
  },
  {
    matchName: /^Frankfurter$/i,
    baseEndpoint: 'https://api.frankfurter.app',
    testPath: '/latest?from=USD&to=EUR,GBP',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  // Development & Open Source
  {
    matchName: /^GitHub$/i,
    baseEndpoint: 'https://api.github.com',
    testPath: '/repos/public-apis/public-apis',
    supportedMethods: ['GET', 'POST', 'PATCH'],
    defaultHeaders: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'AUGUST-PublicAPIs-Connector',
    },
    pagination: 'page',
    supportsWebhooks: true,
    responseFormat: 'json',
    credentialMode: 'bearer',
    credentialParamName: 'Authorization',
    envVarHint: 'GITHUB_TOKEN',
    freeTierStatus: 'freemium',
  },
  {
    matchName: /^Agify\.io$/i,
    baseEndpoint: 'https://api.agify.io',
    testPath: '?name=hasan',
    responseFormat: 'json',
    freeTierStatus: 'freemium',
  },
  {
    matchName: /^Genderize\.io$/i,
    baseEndpoint: 'https://api.genderize.io',
    testPath: '?name=hasan',
    responseFormat: 'json',
    freeTierStatus: 'freemium',
  },
  {
    matchName: /^Nationalize\.io$/i,
    baseEndpoint: 'https://api.nationalize.io',
    testPath: '?name=hasan',
    responseFormat: 'json',
    freeTierStatus: 'freemium',
  },
  {
    matchName: /^IPify$/i,
    baseEndpoint: 'https://api.ipify.org',
    testPath: '?format=json',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  // Dictionaries
  {
    matchName: /^Free Dictionary$/i,
    baseEndpoint: 'https://api.dictionaryapi.dev/api/v2',
    testPath: '/entries/en/intelligence',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
    queryParamMapping: '/entries/en/<word>',
  },
  // Entertainment & Personality
  {
    matchName: /^Advice Slip$/i,
    baseEndpoint: 'https://api.adviceslip.com',
    testPath: '/advice',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^Chuck Norris$/i,
    baseEndpoint: 'https://api.chucknorris.io',
    testPath: '/jokes/random',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^JokeAPI$/i,
    baseEndpoint: 'https://v2.jokeapi.dev',
    testPath: '/joke/Programming?type=single',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^icanhazdadjoke$/i,
    baseEndpoint: 'https://icanhazdadjoke.com',
    testPath: '/',
    defaultHeaders: {
      Accept: 'application/json',
      'User-Agent': 'AUGUST-CommandCenter',
    },
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  // Environment & Weather
  {
    matchName: /^Open-Meteo$/i,
    baseEndpoint: 'https://api.open-meteo.com/v1',
    testPath: '/forecast?latitude=23.8103&longitude=90.4125&current_weather=true',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
    notes: 'Free global weather forecast without API key for non-commercial use',
  },
  {
    matchName: /^wttr\.in$/i,
    baseEndpoint: 'https://wttr.in',
    testPath: '/Dhaka?format=j1',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^OpenWeatherMap$/i,
    baseEndpoint: 'https://api.openweathermap.org/data/2.5',
    testPath: '/weather?q=London',
    credentialMode: 'apiKey_query',
    credentialParamName: 'appid',
    envVarHint: 'OPENWEATHER_API_KEY',
    freeTierStatus: 'freemium',
    responseFormat: 'json',
  },
  {
    matchName: /^Sunrise and Sunset$/i,
    baseEndpoint: 'https://api.sunrise-sunset.org',
    testPath: '/json?lat=23.8103&lng=90.4125&formatted=0',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  // Food & Drink
  {
    matchName: /^TheMealDB$/i,
    baseEndpoint: 'https://www.themealdb.com/api/json/v1/1',
    testPath: '/search.php?s=biryani',
    responseFormat: 'json',
    freeTierStatus: 'freemium',
  },
  {
    matchName: /^TheCocktailDB$/i,
    baseEndpoint: 'https://www.thecocktaildb.com/api/json/v1/1',
    testPath: '/search.php?s=mojito',
    responseFormat: 'json',
    freeTierStatus: 'freemium',
  },
  {
    matchName: /^Open Food Facts$/i,
    baseEndpoint: 'https://world.openfoodfacts.org/api/v2',
    testPath: '/product/737628064502.json',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  // Games & Comics
  {
    matchName: /^PokéAPI|PokeAPI$/i,
    baseEndpoint: 'https://pokeapi.co/api/v2',
    testPath: '/pokemon/pikachu',
    pagination: 'offset',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^Rick and Morty$/i,
    baseEndpoint: 'https://rickandmortyapi.com/graphql',
    testPath: '',
    protocol: 'graphql',
    defaultMethod: 'POST',
    supportedMethods: ['POST', 'GET'],
    sampleGraphqlQuery:
      '{ characters(page: 1) { results { id name status species } } }',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^FreeToGame$/i,
    baseEndpoint: 'https://www.freetogame.com/api',
    testPath: '/games?platform=pc',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  // Geocoding
  {
    matchName: /^REST Countries$/i,
    baseEndpoint: 'https://restcountries.com/v3.1',
    testPath: '/name/bangladesh?fields=name,capital,population,currencies',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^Countries GraphQL|Countries$/i,
    matchHost: /countries\.trevorblades\.com/i,
    baseEndpoint: 'https://countries.trevorblades.com',
    testPath: '',
    protocol: 'graphql',
    defaultMethod: 'POST',
    supportedMethods: ['POST'],
    sampleGraphqlQuery:
      '{ countries(filter: { code: { eq: "BD" } }) { code name capital currency } }',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^Nominatim|OpenStreetMap$/i,
    matchHost: /nominatim\.openstreetmap\.org/i,
    baseEndpoint: 'https://nominatim.openstreetmap.org',
    testPath: '/search?q=Dhaka&format=json&limit=2',
    defaultHeaders: { 'User-Agent': 'AUGUST-CommandCenter/1.0' },
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^Zippopotam/i,
    baseEndpoint: 'https://api.zippopotam.us',
    testPath: '/us/90210',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  // Calendar / Government & Open Data
  {
    matchHost: /date\.nager\.at/i,
    baseEndpoint: 'https://date.nager.at/api/v3',
    testPath: '/PublicHolidays/2026/US',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^Wikipedia$/i,
    baseEndpoint: 'https://en.wikipedia.org/api/rest_v1',
    testPath: '/page/summary/Artificial_intelligence',
    defaultHeaders: { 'User-Agent': 'AUGUST-CommandCenter/1.0' },
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  // News & Social
  {
    matchName: /^HackerNews|Hacker News$/i,
    baseEndpoint: 'https://hacker-news.firebaseio.com/v0',
    testPath: '/topstories.json',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^Spaceflight News$/i,
    baseEndpoint: 'https://api.spaceflightnewsapi.net/v4',
    testPath: '/articles/?limit=3',
    pagination: 'offset',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^NewsAPI$/i,
    baseEndpoint: 'https://newsapi.org/v2',
    testPath: '/top-headlines?country=us',
    credentialMode: 'apiKey_header',
    credentialParamName: 'X-Api-Key',
    envVarHint: 'NEWS_API_KEY',
    freeTierStatus: 'freemium',
    responseFormat: 'json',
  },
  // Science & Math
  {
    matchName: /^SpaceX$/i,
    baseEndpoint: 'https://api.spacexdata.com/v4',
    testPath: '/launches/latest',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^NASA$/i,
    baseEndpoint: 'https://api.nasa.gov',
    testPath: '/planetary/apod?api_key=DEMO_KEY',
    credentialMode: 'apiKey_query',
    credentialParamName: 'api_key',
    envVarHint: 'NASA_API_KEY',
    freeTierStatus: 'verified_free',
    responseFormat: 'json',
  },
  {
    matchName: /^USGS Earthquake$/i,
    baseEndpoint: 'https://earthquake.usgs.gov/fdsnws/event/1',
    testPath: '/query?format=json&limit=3',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^Nobel Prize$/i,
    baseEndpoint: 'https://api.nobelprize.org/2.1',
    testPath: '/laureates?limit=3',
    pagination: 'offset',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^arXiv$/i,
    baseEndpoint: 'https://export.arxiv.org/api',
    testPath: '/query?search_query=all:transformer&max_results=2',
    protocol: 'xml',
    responseFormat: 'xml',
    freeTierStatus: 'verified_free',
    notes: 'Atom XML academic feed parsed into structured JSON',
  },
  // Test Data & Programming
  {
    matchName: /^JSONPlaceholder$/i,
    baseEndpoint: 'https://jsonplaceholder.typicode.com',
    testPath: '/posts/1',
    supportedMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^DummyJSON$/i,
    baseEndpoint: 'https://dummyjson.com',
    testPath: '/products?limit=3',
    supportedMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    pagination: 'offset',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^HTTPBin$/i,
    baseEndpoint: 'https://httpbin.org',
    testPath: '/get',
    supportedMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  // Video & Music
  {
    matchName: /^TVMaze$/i,
    baseEndpoint: 'https://api.tvmaze.com',
    testPath: '/search/shows?q=cosmos',
    responseFormat: 'json',
    freeTierStatus: 'freemium',
  },
  {
    matchName: /^MusicBrainz$/i,
    baseEndpoint: 'https://musicbrainz.org/ws/2',
    testPath: '/artist/?query=mozart&fmt=json&limit=3',
    defaultHeaders: {
      'User-Agent': 'AUGUST-CommandCenter/1.0 (contact@localhost)',
    },
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  // Security & Data Validation
  {
    matchName: /^URLhaus$/i,
    baseEndpoint: 'https://urlhaus-api.abuse.ch/v1',
    testPath: '/urls/recent/limit/3/',
    responseFormat: 'json',
    freeTierStatus: 'verified_free',
  },
  {
    matchName: /^Shodan$/i,
    baseEndpoint: 'https://api.shodan.io',
    testPath: '/api-info',
    credentialMode: 'apiKey_query',
    credentialParamName: 'key',
    envVarHint: 'SHODAN_API_KEY',
    freeTierStatus: 'freemium',
    responseFormat: 'json',
  },
  // Alpha Vantage Finance
  {
    matchName: /^Alpha Vantage$/i,
    baseEndpoint: 'https://www.alphavantage.co',
    testPath: '/query?function=GLOBAL_QUOTE&symbol=IBM',
    credentialMode: 'apiKey_query',
    credentialParamName: 'apikey',
    envVarHint: 'ALPHA_VANTAGE_API_KEY',
    freeTierStatus: 'freemium',
    responseFormat: 'json',
  },
];

export function resolveAdapterProfile(entry: PublicApiSnapshotEntry): {
  profile: PublicApiAdapterProfile;
  envVarHint?: string;
  paidTierSuspected: boolean;
  freeTierStatus: PublicApiFreeTierStatus;
  defaultCredentialMode:
    | 'none'
    | 'apiKey_header'
    | 'apiKey_query'
    | 'bearer'
    | 'basic'
    | 'oauth2_token'
    | 'custom_headers';
  defaultCredentialParam?: string;
} {
  const paidDescFlag =
    /(?<!non-)\b(paid|pricing|subscription|commercial|enterprise|credit|trial|tier)\b/i.test(
      entry.description
    ) && !/non[-\s]?commercial/i.test(entry.description);

  const override = PROVIDER_OVERRIDES.find(
    (o) =>
      (o.matchHost && o.matchHost.test(entry.officialUrl)) ||
      (o.matchName && o.matchName.test(entry.name))
  );

  if (override) {
    const freeTierStatus: PublicApiFreeTierStatus =
      override.freeTierStatus ||
      entry.freeTierHint ||
      (paidDescFlag ? 'freemium' : 'unverified');

    return {
      profile: {
        protocol: override.protocol || 'rest',
        adapterType: 'provider_specific',
        adapterId: `adapter_${entry.id}`,
        baseEndpoint: override.baseEndpoint,
        testPath: override.testPath,
        supportedMethods: override.supportedMethods || ['GET'],
        defaultMethod: override.defaultMethod || 'GET',
        defaultQueryParams: override.defaultQueryParams,
        defaultHeaders: override.defaultHeaders,
        sampleGraphqlQuery: override.sampleGraphqlQuery,
        pagination: override.pagination || 'none',
        supportsWebhooks: Boolean(override.supportsWebhooks),
        responseFormat: override.responseFormat || 'json',
        queryParamMapping: override.queryParamMapping,
        notes: override.notes,
      },
      envVarHint: override.envVarHint,
      paidTierSuspected:
        typeof override.paidTierSuspected === 'boolean'
          ? override.paidTierSuspected
          : paidDescFlag || entry.authType === 'X-Mashape-Key',
      freeTierStatus,
      defaultCredentialMode:
        override.credentialMode ||
        (entry.authType === 'OAuth'
          ? 'oauth2_token'
          : entry.authType === 'apiKey'
          ? 'apiKey_header'
          : entry.authType === 'X-Mashape-Key'
          ? 'custom_headers'
          : 'none'),
      defaultCredentialParam: override.credentialParamName,
    };
  }

  const paidTierSuspected =
    paidDescFlag ||
    entry.authType === 'X-Mashape-Key' ||
    Boolean(entry.catalogSources?.includes('apilayer_featured'));

  // Never label an API free merely because Auth is "No" until verified
  const freeTierStatus: PublicApiFreeTierStatus =
    entry.freeTierHint ||
    (entry.authType === 'X-Mashape-Key'
      ? 'paid_only'
      : paidTierSuspected
      ? 'freemium'
      : 'unverified');

  const urlLower = entry.officialUrl.toLowerCase();
  const descLower = entry.description.toLowerCase();
  const isGraphql = urlLower.includes('graphql') || descLower.includes('graphql');
  const isXml =
    descLower.includes('xml') ||
    descLower.includes('rss') ||
    descLower.includes('atom');
  const isWebhook =
    descLower.includes('webhook') ||
    [
      'Communication',
      'Events',
      'Cloud Storage & File Sharing',
      'Continuous Integration',
      'Email',
      'Social',
    ].includes(entry.category);

  const protocol: PublicApiAdapterProfile['protocol'] = isGraphql
    ? 'graphql'
    : isXml
    ? 'xml'
    : 'rest';

  const defaultCredentialMode =
    entry.authType === 'OAuth'
      ? 'oauth2_token'
      : entry.authType === 'apiKey'
      ? 'apiKey_header'
      : entry.authType === 'X-Mashape-Key'
      ? 'custom_headers'
      : entry.authType === 'User-Agent'
      ? 'custom_headers'
      : 'none';

  const defaultCredentialParam =
    entry.authType === 'X-Mashape-Key'
      ? 'X-Mashape-Key'
      : entry.authType === 'User-Agent'
      ? 'User-Agent'
      : entry.authType === 'apiKey'
      ? 'X-Api-Key'
      : entry.authType === 'OAuth'
      ? 'Authorization'
      : undefined;

  return {
    profile: {
      protocol,
      adapterType: 'universal',
      adapterId: 'universal_connector_v1',
      baseEndpoint: entry.officialUrl.replace(/\/+$/, ''),
      testPath: '',
      supportedMethods: isGraphql
        ? ['POST', 'GET']
        : ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      defaultMethod: isGraphql ? 'POST' : 'GET',
      sampleGraphqlQuery: isGraphql ? '{ __typename }' : undefined,
      pagination: descLower.includes('cursor')
        ? 'cursor'
        : descLower.includes('offset')
        ? 'offset'
        : 'page',
      supportsWebhooks: isWebhook,
      responseFormat: isXml ? 'xml' : 'json',
    },
    paidTierSuspected,
    freeTierStatus,
    defaultCredentialMode,
    defaultCredentialParam,
  };
}
