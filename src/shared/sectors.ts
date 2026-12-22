// Our own sectors: which of our industry groups belong together.
const SECTORS: Record<string, readonly string[]> = {
  Technology: [
    "Chips", "Chip equipment", "Software", "Internet and data services", "Computers and hardware", "Data storage",
    "Electronic components", "Network and radio equipment", "Instruments",
  ],
  "Health care": ["Biotech", "Drug makers", "Medical devices", "Health care services", "Health insurers"],
  Finance: [
    "Banks", "Lenders", "Payments", "Brokers, exchanges and asset managers", "Life and health insurance",
    "Property and casualty insurance", "Insurance brokers and services",
  ],
  Industry: [
    "Machinery", "Electrical equipment", "Aerospace and defence", "Metal products", "Engineering and consulting",
    "Business services", "Distributors", "Waste and environment",
  ],
  "Building and property": ["Homebuilders", "Construction", "Building materials", "Property trusts", "Real estate"],
  "Cars and transport": [
    "Carmakers", "Car and truck parts", "Other vehicles", "Rail and trucking", "Shipping", "Airlines and air freight", "Travel and logistics",
  ],
  "Consumer goods": [
    "Food", "Drinks", "Soft drinks", "Tobacco", "Farming", "Household and personal care", "Clothing and footwear", "Home furnishings",
    "Leisure goods", "Consumer electronics and appliances",
  ],
  "Retail and leisure": [
    "Grocers", "Big-box and department stores", "Online and catalogue retail", "Clothing retail", "Specialty retail", "Car dealers",
    "Restaurants", "Hotels", "Entertainment and casinos", "Education",
  ],
  "Media and telecoms": ["Publishing", "Broadcasting and cable", "Telecoms", "Advertising", "Film, TV and streaming", "Licensing and royalties"],
  Energy: ["Oil and gas producers", "Oilfield services", "Oil refining", "Pipelines", "Coal"],
  Materials: [
    "Gold and silver", "Metal mining", "Quarrying and minerals", "Steel and metals", "Chemicals", "Rubber and plastics", "Paper and packaging",
  ],
  Utilities: ["Electric utilities", "Gas utilities", "Water utilities"],
};

const BY_THEME = new Map(Object.entries(SECTORS).flatMap(([sector, themes]) => themes.map((theme) => [theme, sector] as const)));

/** The sector of a group, whose name is its theme, or its theme and size as in "Chips: large"; "" for none we know. */
export const sectorOf = (group: string) => BY_THEME.get(group.split(":")[0]!) ?? "";
