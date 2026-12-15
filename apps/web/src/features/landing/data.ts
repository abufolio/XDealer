import type {
  DemoCategory,
  DemoDealer,
  DemoOffer,
  DemoProduct,
  DemoPromotion,
} from './types';

/**
 * Local demonstration data for the public landing page.
 * None of these prices, dealers, promotions or barcodes are real market data.
 */

export const DEMO_CATEGORIES: DemoCategory[] = [
  {
    id: 'food',
    icon: 'basket',
    title: { uz: 'Oziq-ovqat', ru: 'Продукты питания' },
    description: { uz: 'Shakar, guruch, yog‘ va asosiy oziq-ovqat mahsulotlari', ru: 'Сахар, рис, масло и основные продукты' },
  },
  {
    id: 'drinks',
    icon: 'cup',
    title: { uz: 'Ichimliklar', ru: 'Напитки' },
    description: { uz: 'Gazli ichimliklar, suv, sharbatlar va boshqalar', ru: 'Газированные напитки, вода, соки и другое' },
  },
  {
    id: 'sweets',
    icon: 'candy',
    title: { uz: 'Shirinliklar', ru: 'Сладости' },
    description: { uz: 'Shokolad, konfet va boshqa shirin mahsulotlar', ru: 'Шоколад, конфеты и другие сладости' },
  },
  {
    id: 'snacks',
    icon: 'snack',
    title: { uz: 'Gazaklar', ru: 'Снеки' },
    description: { uz: 'Chipslar, yong‘oqlar va yengil gazaklar', ru: 'Чипсы, орехи и лёгкие закуски' },
  },
  {
    id: 'household',
    icon: 'spray',
    title: { uz: 'Maishiy kimyo', ru: 'Бытовая химия' },
    description: { uz: 'Kir yuvish va tozalash vositalari', ru: 'Средства для стирки и уборки' },
  },
  {
    id: 'hygiene',
    icon: 'droplet',
    title: { uz: 'Shaxsiy gigiyena', ru: 'Личная гигиена' },
    description: { uz: 'Sovun, gigiyena va parvarish vositalari', ru: 'Мыло, гигиена и средства ухода' },
  },
  {
    id: 'kids',
    icon: 'baby',
    title: { uz: 'Bolalar mahsulotlari', ru: 'Детские товары' },
    description: { uz: 'Tagliklar, bolalar ovqati va parvarish vositalari', ru: 'Подгузники, детское питание и средства ухода' },
  },
];

export const DEMO_PRODUCTS: DemoProduct[] = [
  {
    id: 'coca-cola-15',
    name: 'Coca-Cola 1.5 L',
    brand: 'Coca-Cola',
    category: 'drinks',
    size: '1.5 L',
    packaging: { uz: 'Plastik butilka', ru: 'Пластиковая бутылка' },
    barcode: '9990000000015',
    visual: { shape: 'bottle', accent: '#d92d20', label: 'Cola' },
    lowestPrice: 11800,
    dealerCount: 3,
    updatedDaysAgo: 0,
    popular: true,
  },
  {
    id: 'coca-cola-zero-15',
    name: 'Coca-Cola Zero 1.5 L',
    brand: 'Coca-Cola',
    category: 'drinks',
    size: '1.5 L',
    packaging: { uz: 'Plastik butilka', ru: 'Пластиковая бутылка' },
    barcode: '9990000000022',
    visual: { shape: 'bottle', accent: '#1f2937', label: 'Zero' },
    lowestPrice: 11900,
    dealerCount: 2,
    updatedDaysAgo: 2,
    popular: true,
  },
  {
    id: 'nestle-water-15',
    name: 'Nestlé Pure Life 1.5 L',
    brand: 'Nestlé',
    category: 'drinks',
    size: '1.5 L',
    packaging: { uz: 'Plastik butilka', ru: 'Пластиковая бутылка' },
    barcode: '9990000000039',
    visual: { shape: 'bottle', accent: '#0e7490', label: 'Water' },
    lowestPrice: 5100,
    dealerCount: 3,
    updatedDaysAgo: 1,
    popular: true,
  },
  {
    id: 'pepsi-15',
    name: 'Pepsi 1.5 L',
    brand: 'Pepsi',
    category: 'drinks',
    size: '1.5 L',
    packaging: { uz: 'Plastik butilka', ru: 'Пластиковая бутылка' },
    barcode: '9990000000046',
    visual: { shape: 'bottle', accent: '#1d4ed8', label: 'Pepsi' },
    lowestPrice: 11500,
    dealerCount: 2,
    updatedDaysAgo: 3,
    popular: true,
  },
  {
    id: 'sugar-1kg',
    name: 'Shakar 1 kg',
    brand: 'Shakar',
    category: 'food',
    size: '1 kg',
    packaging: { uz: 'Qog‘oz qadoq', ru: 'Бумажная упаковка' },
    barcode: '9990000000053',
    visual: { shape: 'bag', accent: '#0ea5e9', label: '1 kg' },
    lowestPrice: 12200,
    dealerCount: 3,
    updatedDaysAgo: 2,
    popular: true,
  },
  {
    id: 'rice-1kg',
    name: 'Guruch 1 kg',
    brand: 'Guruch',
    category: 'food',
    size: '1 kg',
    packaging: { uz: 'Polietilen qadoq', ru: 'Полиэтиленовый пакет' },
    barcode: '9990000000060',
    visual: { shape: 'bag', accent: '#b45309', label: 'Rice' },
    lowestPrice: 16800,
    dealerCount: 2,
    updatedDaysAgo: 5,
    popular: true,
  },
  {
    id: 'sunflower-oil-1l',
    name: 'Kungaboqar yog‘i 1 L',
    brand: 'Kungaboqar',
    category: 'food',
    size: '1 L',
    packaging: { uz: 'Plastik butilka', ru: 'Пластиковая бутылка' },
    barcode: '9990000000077',
    visual: { shape: 'bottle', accent: '#ca8a04', label: 'Oil' },
    lowestPrice: 19500,
    dealerCount: 2,
    updatedDaysAgo: 1,
    popular: true,
  },
  {
    id: 'lays-chips-140g',
    name: 'Lay’s chips 140 g',
    brand: 'Lay’s',
    category: 'snacks',
    size: '140 g',
    packaging: { uz: 'Flow-pack qadoq', ru: 'Упаковка flow-pack' },
    barcode: '9990000000084',
    visual: { shape: 'pack', accent: '#eab308', label: 'Chips' },
    lowestPrice: 21500,
    dealerCount: 2,
    updatedDaysAgo: 2,
    popular: true,
  },
  {
    id: 'sweets-bar-50g',
    name: 'Shokolad baton 50 g',
    brand: 'Sweet Bar',
    category: 'sweets',
    size: '50 g',
    packaging: { uz: 'Individual o‘ram', ru: 'Индивидуальная обёртка' },
    barcode: '9990000000091',
    visual: { shape: 'bar', accent: '#7c3aed', label: 'Bar' },
    lowestPrice: 7500,
    dealerCount: 2,
    updatedDaysAgo: 1,
    popular: true,
  },
  {
    id: 'laundry-powder-3kg',
    name: 'Kir yuvish kukuni 3 kg',
    brand: 'Clean Wash',
    category: 'household',
    size: '3 kg',
    packaging: { uz: 'Karton quti', ru: 'Картонная коробка' },
    barcode: '9990000000107',
    visual: { shape: 'box', accent: '#2563eb', label: '3 kg' },
    lowestPrice: 78000,
    dealerCount: 2,
    updatedDaysAgo: 4,
    popular: true,
  },
  {
    id: 'soap-90g',
    name: 'Hojatxona sovuni 90 g',
    brand: 'Fresh Care',
    category: 'hygiene',
    size: '90 g',
    packaging: { uz: 'Individual qadoq', ru: 'Индивидуальная упаковка' },
    barcode: '9990000000114',
    visual: { shape: 'bar', accent: '#0d9488', label: 'Soap' },
    lowestPrice: 6500,
    dealerCount: 2,
    updatedDaysAgo: 2,
    popular: true,
  },
  {
    id: 'diapers-size4',
    name: 'Bolalar tagligi 4-o‘lcham',
    brand: 'BabySoft',
    category: 'kids',
    size: '8–14 kg',
    packaging: { uz: 'Polietilen qadoq', ru: 'Полиэтиленовая упаковка' },
    barcode: '9990000000121',
    visual: { shape: 'pack', accent: '#db2777', label: 'Size 4' },
    lowestPrice: 135000,
    dealerCount: 2,
    updatedDaysAgo: 1,
    popular: true,
  },
];

export const DEMO_DEALERS: DemoDealer[] = [
  {
    id: 'namangan-savdo',
    name: 'Namangan Savdo Markazi',
    initials: 'NS',
    tone: 'blue',
    verified: true,
    description: { uz: 'Ichimliklar va oziq-ovqat mahsulotlari bo‘yicha namunaviy diler.', ru: 'Демонстрационный дилер по напиткам и продуктам питания.' },
    regions: [
      { uz: 'Namangan viloyati', ru: 'Наманганская область' },
      { uz: 'Namangan shahri', ru: 'город Наманган' },
    ],
    categories: ['drinks', 'food', 'snacks'],
    offersCount: 48,
  },
  {
    id: 'fargona-taminot',
    name: 'Farg‘ona Ta’minot',
    initials: 'FT',
    tone: 'teal',
    verified: true,
    description: { uz: 'Ichimliklar, shirinliklar va gazaklar bo‘yicha namunaviy diler.', ru: 'Демонстрационный дилер по напиткам, сладостям и снекам.' },
    regions: [
      { uz: 'Namangan viloyati', ru: 'Наманганская область' },
      { uz: 'Farg‘ona viloyati', ru: 'Ферганская область' },
    ],
    categories: ['drinks', 'sweets', 'snacks'],
    offersCount: 36,
  },
  {
    id: 'andijon-optom',
    name: 'Andijon Optom Savdo',
    initials: 'AO',
    tone: 'indigo',
    verified: true,
    description: { uz: 'Oziq-ovqat va maishiy kimyo bo‘yicha namunaviy diler.', ru: 'Демонстрационный дилер по продуктам и бытовой химии.' },
    regions: [
      { uz: 'Andijon viloyati', ru: 'Андижанская область' },
      { uz: 'Namangan viloyati', ru: 'Наманганская область' },
    ],
    categories: ['food', 'household'],
    offersCount: 27,
  },
  {
    id: 'toshkent-distribyutsiya',
    name: 'Toshkent Distribyutsiya',
    initials: 'TD',
    tone: 'slate',
    verified: false,
    description: { uz: 'Gigiyena va bolalar mahsulotlari bo‘yicha namunaviy diler.', ru: 'Демонстрационный дилер по гигиене и детским товарам.' },
    regions: [
      { uz: 'Toshkent shahri', ru: 'город Ташкент' },
      { uz: 'Toshkent viloyati', ru: 'Ташкентская область' },
    ],
    categories: ['hygiene', 'kids', 'household'],
    offersCount: 33,
  },
];

export const DEMO_OFFERS: DemoOffer[] = [
  // Coca-Cola 1.5 L — all three offers are priced per single 1.5 L bottle.
  {
    id: 'offer-cc-a',
    productId: 'coca-cola-15',
    dealerId: 'namangan-savdo',
    price: 12000,
    unit: { uz: '1 dona (1.5 L)', ru: '1 шт (1.5 л)' },
    unitKey: 'bottle-1.5l',
    minOrder: { uz: '1 quti (12 dona)', ru: '1 коробка (12 шт)' },
    region: { uz: 'Namangan viloyati', ru: 'Наманганская область' },
    updatedDaysAgo: 0,
  },
  {
    id: 'offer-cc-b',
    productId: 'coca-cola-15',
    dealerId: 'fargona-taminot',
    price: 11800,
    unit: { uz: '1 dona (1.5 L)', ru: '1 шт (1.5 л)' },
    unitKey: 'bottle-1.5l',
    minOrder: { uz: '3 quti (36 dona)', ru: '3 коробки (36 шт)' },
    region: { uz: 'Namangan viloyati', ru: 'Наманганская область' },
    updatedDaysAgo: 2,
  },
  {
    id: 'offer-cc-c',
    productId: 'coca-cola-15',
    dealerId: 'andijon-optom',
    price: 12200,
    unit: { uz: '1 dona (1.5 L)', ru: '1 шт (1.5 л)' },
    unitKey: 'bottle-1.5l',
    minOrder: { uz: '1 quti (12 dona)', ru: '1 коробка (12 шт)' },
    region: { uz: 'Andijon viloyati', ru: 'Андижанская область' },
    updatedDaysAgo: 5,
  },

  // Nestlé Pure Life 1.5 L — comparable unit: 1 bottle (1.5 L).
  {
    id: 'offer-nw-a',
    productId: 'nestle-water-15',
    dealerId: 'namangan-savdo',
    price: 5200,
    unit: { uz: '1 dona (1.5 L)', ru: '1 шт (1.5 л)' },
    unitKey: 'bottle-1.5l',
    minOrder: { uz: '1 quti (12 dona)', ru: '1 коробка (12 шт)' },
    region: { uz: 'Namangan viloyati', ru: 'Наманганская область' },
    updatedDaysAgo: 1,
  },
  {
    id: 'offer-nw-b',
    productId: 'nestle-water-15',
    dealerId: 'fargona-taminot',
    price: 5400,
    unit: { uz: '1 dona (1.5 L)', ru: '1 шт (1.5 л)' },
    unitKey: 'bottle-1.5l',
    minOrder: { uz: '2 quti (24 dona)', ru: '2 коробки (24 шт)' },
    region: { uz: 'Namangan viloyati', ru: 'Наманганская область' },
    updatedDaysAgo: 3,
  },
  {
    id: 'offer-nw-c',
    productId: 'nestle-water-15',
    dealerId: 'andijon-optom',
    price: 5100,
    unit: { uz: '1 dona (1.5 L)', ru: '1 шт (1.5 л)' },
    unitKey: 'bottle-1.5l',
    minOrder: { uz: '1 quti (12 dona)', ru: '1 коробка (12 шт)' },
    region: { uz: 'Andijon viloyati', ru: 'Андижанская область' },
    updatedDaysAgo: 2,
  },

  // Sugar 1 kg — comparable unit: 1 kg.
  {
    id: 'offer-sg-a',
    productId: 'sugar-1kg',
    dealerId: 'namangan-savdo',
    price: 12500,
    unit: { uz: '1 dona (1 kg)', ru: '1 шт (1 кг)' },
    unitKey: 'pack-1kg',
    minOrder: { uz: '1 quti (20 dona)', ru: '1 коробка (20 шт)' },
    region: { uz: 'Namangan viloyati', ru: 'Наманганская область' },
    updatedDaysAgo: 2,
  },
  {
    id: 'offer-sg-b',
    productId: 'sugar-1kg',
    dealerId: 'andijon-optom',
    price: 12200,
    unit: { uz: '1 dona (1 kg)', ru: '1 шт (1 кг)' },
    unitKey: 'pack-1kg',
    minOrder: { uz: '2 quti (40 dona)', ru: '2 коробки (40 шт)' },
    region: { uz: 'Andijon viloyati', ru: 'Андижанская область' },
    updatedDaysAgo: 1,
  },
  {
    id: 'offer-sg-c',
    productId: 'sugar-1kg',
    dealerId: 'fargona-taminot',
    price: 12900,
    unit: { uz: '1 dona (1 kg)', ru: '1 шт (1 кг)' },
    unitKey: 'pack-1kg',
    minOrder: { uz: '1 quti (20 dona)', ru: '1 коробка (20 шт)' },
    region: { uz: 'Farg‘ona viloyati', ru: 'Ферганская область' },
    updatedDaysAgo: 6,
  },

  // Pepsi 1.5 L — comparable unit: 1 bottle (1.5 L).
  {
    id: 'offer-pp-a',
    productId: 'pepsi-15',
    dealerId: 'namangan-savdo',
    price: 11500,
    unit: { uz: '1 dona (1.5 L)', ru: '1 шт (1.5 л)' },
    unitKey: 'bottle-1.5l',
    minOrder: { uz: '1 quti (12 dona)', ru: '1 коробка (12 шт)' },
    region: { uz: 'Namangan viloyati', ru: 'Наманганская область' },
    updatedDaysAgo: 1,
  },
  {
    id: 'offer-pp-b',
    productId: 'pepsi-15',
    dealerId: 'fargona-taminot',
    price: 11700,
    unit: { uz: '1 dona (1.5 L)', ru: '1 шт (1.5 л)' },
    unitKey: 'bottle-1.5l',
    minOrder: { uz: '2 quti (24 dona)', ru: '2 коробки (24 шт)' },
    region: { uz: 'Namangan viloyati', ru: 'Наманганская область' },
    updatedDaysAgo: 2,
  },
];

export const DEMO_PROMOTIONS: DemoPromotion[] = [
  {
    id: 'promo-1',
    productId: 'coca-cola-15',
    dealerId: 'namangan-savdo',
    oldPrice: 12000,
    promoPrice: 10800,
    discountPercent: 10,
    validUntilIso: '2026-12-31',
  },
  {
    id: 'promo-2',
    productId: 'nestle-water-15',
    dealerId: 'fargona-taminot',
    oldPrice: 5200,
    promoPrice: 4500,
    discountPercent: 13,
    validUntilIso: '2026-12-25',
  },
  {
    id: 'promo-3',
    productId: 'laundry-powder-3kg',
    dealerId: 'toshkent-distribyutsiya',
    oldPrice: 78000,
    promoPrice: 69900,
    discountPercent: 10,
    validUntilIso: '2027-01-15',
  },
];

export const DEMO_OFFER_PRODUCT_IDS: ReadonlySet<string> = new Set(
  DEMO_OFFERS.map((offer) => offer.productId),
);

export function findProduct(productId: string): DemoProduct | undefined {
  return DEMO_PRODUCTS.find((product) => product.id === productId);
}

export function findDealer(dealerId: string): DemoDealer | undefined {
  return DEMO_DEALERS.find((dealer) => dealer.id === dealerId);
}

export function findCategory(categoryId: string): DemoCategory | undefined {
  return DEMO_CATEGORIES.find((category) => category.id === categoryId);
}

export function getOffersForProduct(productId: string): DemoOffer[] {
  return DEMO_OFFERS.filter((offer) => offer.productId === productId)
    .slice()
    .sort((left, right) => left.price - right.price);
}

export function getProductsWithOffers(): DemoProduct[] {
  return DEMO_PRODUCTS.filter((product) => DEMO_OFFER_PRODUCT_IDS.has(product.id));
}
