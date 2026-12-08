/**
 * Geography for recruits (mechanic 1.10): how much basketball talent each state produces,
 * plus cities to use as hometowns. Weights approximate the share of D-I players by home state.
 */

export interface StateInfo {
  code: string;
  name: string;
  /** Relative share of D-I level talent. */
  talent: number;
  region: 'Northeast' | 'Mid-Atlantic' | 'Southeast' | 'South' | 'Midwest' | 'Plains' | 'Southwest' | 'Mountain' | 'West';
  lat: number;
  lon: number;
  cities: string[];
}

export const STATES: StateInfo[] = [
  { code: 'AL', name: 'Alabama', talent: 2.2, region: 'Southeast', lat: 32.8, lon: -86.8, cities: ['Birmingham', 'Montgomery', 'Mobile', 'Huntsville', 'Tuscaloosa', 'Dothan', 'Auburn'] },
  { code: 'AK', name: 'Alaska', talent: 0.1, region: 'West', lat: 61.2, lon: -149.9, cities: ['Anchorage', 'Fairbanks', 'Juneau'] },
  { code: 'AZ', name: 'Arizona', talent: 2.0, region: 'Southwest', lat: 33.4, lon: -112.0, cities: ['Phoenix', 'Tucson', 'Mesa', 'Chandler', 'Scottsdale', 'Gilbert', 'Glendale'] },
  { code: 'AR', name: 'Arkansas', talent: 1.2, region: 'South', lat: 34.7, lon: -92.3, cities: ['Little Rock', 'Fayetteville', 'Fort Smith', 'Jonesboro', 'Pine Bluff', 'Conway'] },
  { code: 'CA', name: 'California', talent: 8.5, region: 'West', lat: 34.5, lon: -118.8, cities: ['Los Angeles', 'Long Beach', 'Oakland', 'San Diego', 'Sacramento', 'Fresno', 'San Jose', 'Inglewood', 'Compton', 'Santa Ana', 'Riverside', 'Chatsworth', 'Bakersfield', 'Stockton', 'Vallejo', 'Pasadena', 'Torrance', 'Richmond'] },
  { code: 'CO', name: 'Colorado', talent: 1.0, region: 'Mountain', lat: 39.7, lon: -105.0, cities: ['Denver', 'Aurora', 'Colorado Springs', 'Fort Collins', 'Pueblo', 'Lakewood'] },
  { code: 'CT', name: 'Connecticut', talent: 1.3, region: 'Northeast', lat: 41.6, lon: -72.7, cities: ['Hartford', 'Bridgeport', 'New Haven', 'Stamford', 'Waterbury', 'New Britain'] },
  { code: 'DE', name: 'Delaware', talent: 0.4, region: 'Mid-Atlantic', lat: 39.2, lon: -75.5, cities: ['Wilmington', 'Dover', 'Newark'] },
  { code: 'DC', name: 'District of Columbia', talent: 1.6, region: 'Mid-Atlantic', lat: 38.9, lon: -77.0, cities: ['Washington'] },
  { code: 'FL', name: 'Florida', talent: 6.5, region: 'Southeast', lat: 28.5, lon: -81.5, cities: ['Miami', 'Orlando', 'Jacksonville', 'Tampa', 'Fort Lauderdale', 'Tallahassee', 'St. Petersburg', 'Gainesville', 'Pensacola', 'Fort Myers', 'Lakeland', 'Daytona Beach'] },
  { code: 'GA', name: 'Georgia', talent: 6.0, region: 'Southeast', lat: 33.7, lon: -84.4, cities: ['Atlanta', 'Savannah', 'Augusta', 'Macon', 'Columbus', 'Decatur', 'Marietta', 'Albany', 'Athens', 'Norcross'] },
  { code: 'HI', name: 'Hawaii', talent: 0.2, region: 'West', lat: 21.3, lon: -157.8, cities: ['Honolulu', 'Hilo', 'Kailua'] },
  { code: 'ID', name: 'Idaho', talent: 0.4, region: 'Mountain', lat: 43.6, lon: -116.2, cities: ['Boise', 'Meridian', 'Nampa', 'Idaho Falls', 'Pocatello'] },
  { code: 'IL', name: 'Illinois', talent: 4.5, region: 'Midwest', lat: 41.9, lon: -87.6, cities: ['Chicago', 'Peoria', 'Rockford', 'Springfield', 'Champaign', 'Evanston', 'Aurora', 'Joliet', 'Bolingbrook', 'East St. Louis'] },
  { code: 'IN', name: 'Indiana', talent: 3.6, region: 'Midwest', lat: 39.8, lon: -86.2, cities: ['Indianapolis', 'Fort Wayne', 'Gary', 'South Bend', 'Evansville', 'Anderson', 'Muncie', 'Lafayette', 'Bloomington'] },
  { code: 'IA', name: 'Iowa', talent: 1.0, region: 'Plains', lat: 41.6, lon: -93.6, cities: ['Des Moines', 'Cedar Rapids', 'Davenport', 'Sioux City', 'Waterloo', 'Iowa City'] },
  { code: 'KS', name: 'Kansas', talent: 1.0, region: 'Plains', lat: 38.5, lon: -97.5, cities: ['Wichita', 'Kansas City', 'Topeka', 'Overland Park', 'Olathe', 'Lawrence'] },
  { code: 'KY', name: 'Kentucky', talent: 1.6, region: 'South', lat: 38.2, lon: -85.7, cities: ['Louisville', 'Lexington', 'Bowling Green', 'Owensboro', 'Covington', 'Paducah'] },
  { code: 'LA', name: 'Louisiana', talent: 2.2, region: 'South', lat: 30.5, lon: -91.1, cities: ['New Orleans', 'Baton Rouge', 'Shreveport', 'Lafayette', 'Lake Charles', 'Monroe'] },
  { code: 'ME', name: 'Maine', talent: 0.2, region: 'Northeast', lat: 44.3, lon: -69.8, cities: ['Portland', 'Bangor', 'Lewiston'] },
  { code: 'MD', name: 'Maryland', talent: 3.5, region: 'Mid-Atlantic', lat: 39.0, lon: -76.8, cities: ['Baltimore', 'Silver Spring', 'Bowie', 'Upper Marlboro', 'Hyattsville', 'Columbia', 'Laurel', 'Rockville', 'Frederick'] },
  { code: 'MA', name: 'Massachusetts', talent: 1.6, region: 'Northeast', lat: 42.3, lon: -71.4, cities: ['Boston', 'Worcester', 'Springfield', 'Lowell', 'Brockton', 'Lynn', 'Cambridge'] },
  { code: 'MI', name: 'Michigan', talent: 3.4, region: 'Midwest', lat: 42.6, lon: -84.0, cities: ['Detroit', 'Grand Rapids', 'Flint', 'Lansing', 'Saginaw', 'Ann Arbor', 'Southfield', 'Kalamazoo', 'Pontiac'] },
  { code: 'MN', name: 'Minnesota', talent: 1.5, region: 'Plains', lat: 44.9, lon: -93.2, cities: ['Minneapolis', 'St. Paul', 'Rochester', 'Duluth', 'Hopkins', 'Bloomington'] },
  { code: 'MS', name: 'Mississippi', talent: 1.8, region: 'South', lat: 32.3, lon: -89.9, cities: ['Jackson', 'Gulfport', 'Hattiesburg', 'Meridian', 'Tupelo', 'Greenville', 'Starkville'] },
  { code: 'MO', name: 'Missouri', talent: 2.0, region: 'Plains', lat: 38.6, lon: -92.2, cities: ['St. Louis', 'Kansas City', 'Springfield', 'Columbia', 'Independence', 'Florissant'] },
  { code: 'MT', name: 'Montana', talent: 0.2, region: 'Mountain', lat: 46.9, lon: -110.4, cities: ['Billings', 'Missoula', 'Great Falls', 'Bozeman'] },
  { code: 'NE', name: 'Nebraska', talent: 0.6, region: 'Plains', lat: 41.2, lon: -96.0, cities: ['Omaha', 'Lincoln', 'Grand Island', 'Bellevue'] },
  { code: 'NV', name: 'Nevada', talent: 0.9, region: 'Mountain', lat: 36.2, lon: -115.1, cities: ['Las Vegas', 'Henderson', 'Reno', 'North Las Vegas'] },
  { code: 'NH', name: 'New Hampshire', talent: 0.3, region: 'Northeast', lat: 43.2, lon: -71.5, cities: ['Manchester', 'Nashua', 'Concord', 'Exeter'] },
  { code: 'NJ', name: 'New Jersey', talent: 3.2, region: 'Mid-Atlantic', lat: 40.3, lon: -74.5, cities: ['Newark', 'Jersey City', 'Paterson', 'Camden', 'Trenton', 'Elizabeth', 'Plainfield', 'Hackensack', 'Roselle'] },
  { code: 'NM', name: 'New Mexico', talent: 0.4, region: 'Southwest', lat: 35.1, lon: -106.6, cities: ['Albuquerque', 'Las Cruces', 'Santa Fe', 'Rio Rancho'] },
  { code: 'NY', name: 'New York', talent: 5.0, region: 'Northeast', lat: 40.9, lon: -73.9, cities: ['New York', 'Brooklyn', 'Bronx', 'Queens', 'Buffalo', 'Rochester', 'Syracuse', 'Albany', 'Mount Vernon', 'Yonkers', 'Long Island'] },
  { code: 'NC', name: 'North Carolina', talent: 4.6, region: 'Southeast', lat: 35.6, lon: -79.4, cities: ['Charlotte', 'Raleigh', 'Durham', 'Greensboro', 'Winston-Salem', 'Fayetteville', 'Wilmington', 'Asheville', 'High Point', 'Goldsboro'] },
  { code: 'ND', name: 'North Dakota', talent: 0.2, region: 'Plains', lat: 46.9, lon: -96.8, cities: ['Fargo', 'Bismarck', 'Grand Forks', 'Minot'] },
  { code: 'OH', name: 'Ohio', talent: 4.4, region: 'Midwest', lat: 40.2, lon: -82.8, cities: ['Columbus', 'Cleveland', 'Cincinnati', 'Toledo', 'Akron', 'Dayton', 'Youngstown', 'Canton', 'Lorain'] },
  { code: 'OK', name: 'Oklahoma', talent: 1.2, region: 'Plains', lat: 35.5, lon: -97.5, cities: ['Oklahoma City', 'Tulsa', 'Norman', 'Lawton', 'Edmond', 'Broken Arrow'] },
  { code: 'OR', name: 'Oregon', talent: 0.8, region: 'West', lat: 45.5, lon: -122.7, cities: ['Portland', 'Eugene', 'Salem', 'Beaverton', 'Medford'] },
  { code: 'PA', name: 'Pennsylvania', talent: 3.6, region: 'Mid-Atlantic', lat: 40.4, lon: -77.2, cities: ['Philadelphia', 'Pittsburgh', 'Allentown', 'Harrisburg', 'Chester', 'Reading', 'Erie', 'Scranton', 'Lancaster'] },
  { code: 'RI', name: 'Rhode Island', talent: 0.3, region: 'Northeast', lat: 41.8, lon: -71.4, cities: ['Providence', 'Pawtucket', 'Warwick', 'Cranston'] },
  { code: 'SC', name: 'South Carolina', talent: 2.0, region: 'Southeast', lat: 34.0, lon: -81.0, cities: ['Columbia', 'Charleston', 'Greenville', 'Spartanburg', 'Rock Hill', 'Florence', 'Sumter'] },
  { code: 'SD', name: 'South Dakota', talent: 0.2, region: 'Plains', lat: 43.6, lon: -96.7, cities: ['Sioux Falls', 'Rapid City', 'Aberdeen'] },
  { code: 'TN', name: 'Tennessee', talent: 3.0, region: 'South', lat: 35.9, lon: -86.6, cities: ['Memphis', 'Nashville', 'Knoxville', 'Chattanooga', 'Clarksville', 'Murfreesboro', 'Jackson'] },
  { code: 'TX', name: 'Texas', talent: 9.0, region: 'Southwest', lat: 31.0, lon: -97.5, cities: ['Houston', 'Dallas', 'San Antonio', 'Austin', 'Fort Worth', 'Arlington', 'El Paso', 'Duncanville', 'Beaumont', 'Killeen', 'Lubbock', 'Waco', 'Plano', 'DeSoto', 'Garland', 'Corpus Christi', 'Tyler', 'Mansfield'] },
  { code: 'UT', name: 'Utah', talent: 0.9, region: 'Mountain', lat: 40.7, lon: -111.9, cities: ['Salt Lake City', 'Provo', 'Ogden', 'Orem', 'Lehi', 'St. George'] },
  { code: 'VT', name: 'Vermont', talent: 0.1, region: 'Northeast', lat: 44.5, lon: -73.2, cities: ['Burlington', 'Rutland'] },
  { code: 'VA', name: 'Virginia', talent: 3.4, region: 'Mid-Atlantic', lat: 37.5, lon: -77.4, cities: ['Richmond', 'Norfolk', 'Virginia Beach', 'Hampton', 'Newport News', 'Alexandria', 'Chesapeake', 'Roanoke', 'Portsmouth', 'Fairfax'] },
  { code: 'WA', name: 'Washington', talent: 1.8, region: 'West', lat: 47.4, lon: -122.3, cities: ['Seattle', 'Tacoma', 'Spokane', 'Kent', 'Federal Way', 'Everett', 'Vancouver'] },
  { code: 'WV', name: 'West Virginia', talent: 0.5, region: 'Mid-Atlantic', lat: 38.4, lon: -81.6, cities: ['Charleston', 'Huntington', 'Morgantown', 'Wheeling'] },
  { code: 'WI', name: 'Wisconsin', talent: 1.6, region: 'Midwest', lat: 43.1, lon: -88.5, cities: ['Milwaukee', 'Madison', 'Green Bay', 'Racine', 'Kenosha', 'Appleton'] },
  { code: 'WY', name: 'Wyoming', talent: 0.1, region: 'Mountain', lat: 41.1, lon: -104.8, cities: ['Cheyenne', 'Casper', 'Laramie'] },
];

export const STATE_BY_CODE: Record<string, StateInfo> = Object.fromEntries(STATES.map((s) => [s.code, s]));

/** International pipelines: share of international talent by country, and cities. */
export const INTERNATIONAL: { country: string; weight: number; cities: string[] }[] = [
  { country: 'Canada', weight: 14, cities: ['Toronto', 'Mississauga', 'Montreal', 'Vancouver', 'Ottawa', 'Brampton', 'Hamilton'] },
  { country: 'Australia', weight: 9, cities: ['Melbourne', 'Sydney', 'Brisbane', 'Perth', 'Adelaide', 'Canberra'] },
  { country: 'Nigeria', weight: 6, cities: ['Lagos', 'Abuja', 'Port Harcourt', 'Ibadan', 'Enugu'] },
  { country: 'France', weight: 5, cities: ['Paris', 'Lyon', 'Marseille', 'Lille', 'Nantes'] },
  { country: 'Senegal', weight: 3, cities: ['Dakar', 'Thies', 'Saint-Louis'] },
  { country: 'Mali', weight: 2, cities: ['Bamako', 'Sikasso'] },
  { country: 'Cameroon', weight: 2, cities: ['Yaounde', 'Douala'] },
  { country: 'DR Congo', weight: 1.5, cities: ['Kinshasa', 'Lubumbashi'] },
  { country: 'South Sudan', weight: 1.5, cities: ['Juba', 'Wau'] },
  { country: 'Serbia', weight: 3, cities: ['Belgrade', 'Novi Sad', 'Nis'] },
  { country: 'Lithuania', weight: 2, cities: ['Vilnius', 'Kaunas', 'Klaipeda'] },
  { country: 'Spain', weight: 3, cities: ['Madrid', 'Barcelona', 'Valencia', 'Malaga'] },
  { country: 'Germany', weight: 3, cities: ['Berlin', 'Munich', 'Hamburg', 'Bamberg'] },
  { country: 'Greece', weight: 1.5, cities: ['Athens', 'Thessaloniki'] },
  { country: 'Finland', weight: 1.5, cities: ['Helsinki', 'Espoo', 'Tampere'] },
  { country: 'Latvia', weight: 1, cities: ['Riga', 'Liepaja'] },
  { country: 'Croatia', weight: 1.5, cities: ['Zagreb', 'Split', 'Zadar'] },
  { country: 'Turkey', weight: 1, cities: ['Istanbul', 'Ankara', 'Izmir'] },
  { country: 'Dominican Republic', weight: 1.5, cities: ['Santo Domingo', 'Santiago'] },
  { country: 'Puerto Rico', weight: 1.5, cities: ['San Juan', 'Bayamon', 'Ponce'] },
  { country: 'United Kingdom', weight: 2.5, cities: ['London', 'Manchester', 'Birmingham', 'Glasgow'] },
  { country: 'Italy', weight: 1.5, cities: ['Milan', 'Rome', 'Bologna'] },
  { country: 'Israel', weight: 1, cities: ['Tel Aviv', 'Jerusalem', 'Haifa'] },
  { country: 'Japan', weight: 1, cities: ['Tokyo', 'Osaka', 'Yokohama'] },
  { country: 'New Zealand', weight: 2, cities: ['Auckland', 'Wellington', 'Christchurch'] },
  { country: 'Brazil', weight: 1, cities: ['Sao Paulo', 'Rio de Janeiro', 'Brasilia'] },
  { country: 'Bahamas', weight: 1, cities: ['Nassau', 'Freeport'] },
];

/** Share of each incoming D-I class that is international. */
export const INTERNATIONAL_SHARE = 0.09;

/** Great-circle distance in miles. */
export function distanceMiles(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 3958.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
