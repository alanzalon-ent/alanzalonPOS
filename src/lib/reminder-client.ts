// Reminder Coffee Shop (Al Nakheel, Riyadh) — first Alanzalon POS client.
// Menu extracted verbatim from the in-store menu as published on the Reminder
// website (reminder-static-site/index.html, MENU data): English name, Arabic
// name, SAR price. Category mapping for POS stations: coffee drinks and V60
// -> Coffee (Bar), matcha / karkadeh / iced teas -> Non-Coffee (Bar),
// sweets -> Pastries (Kitchen).
// Product ids are deterministic UUIDs (uuid5 of the item name) so loading the
// menu twice updates the same products instead of duplicating them.
import { SAUDI_VAT_RATE, type Category, type Product, type State } from "./pos-store";

export interface ReminderMenuItem {
  id: string;
  name: string;
  nameAr: string;
  category: Category;
  price: number; // SAR
  stock: number;
  emoji: string;
}

export const reminderStoreDetails = {
  name: "Reminder Coffee Shop",
  owner: "",
  logo: "",
  address: "Said Ibn Amer, Al Nakheel, Riyadh 12394, Saudi Arabia",
  contact: "056 352 0830",
  instagram: "@reminder_cafe",
};

export const reminderMenu: ReminderMenuItem[] = [
  { id: "92f7535d-e625-5329-ba21-67300ebb543e", name: "Iced Americano", nameAr: "أمريكانو", category: "Coffee", price: 13, stock: 100, emoji: "🧊" },
  { id: "bba7b2a4-b10c-57b5-95d3-e0ce162872f5", name: "Iced Spanish Latte", nameAr: "سبانيش لاتيه بارد", category: "Coffee", price: 22, stock: 100, emoji: "🧊" },
  { id: "87455c3d-cfa3-5eb3-b3e1-663f8e265a39", name: "Iced Latte", nameAr: "لاتيه بارد", category: "Coffee", price: 18, stock: 100, emoji: "🧊" },
  { id: "e565da1a-be07-5bdc-b67a-998ab2d70e65", name: "Karkadeh", nameAr: "كركديه", category: "Non-Coffee", price: 20, stock: 100, emoji: "🌺" },
  { id: "49d146c3-28fa-57a1-9afd-f73f272e9a97", name: "Watermelon Iced Tea", nameAr: "آيس تي بطيخ", category: "Non-Coffee", price: 20, stock: 100, emoji: "🧋" },
  { id: "9e5489be-3eef-5459-b720-0345bd368ad0", name: "Peach Iced Tea", nameAr: "آيس تي خوخ", category: "Non-Coffee", price: 20, stock: 100, emoji: "🧋" },
  { id: "292d4e12-e7b5-5391-9960-ac297c594250", name: "Freddo", nameAr: "الفريدو", category: "Coffee", price: 16, stock: 100, emoji: "🧊" },
  { id: "7560f78e-a666-5c06-aeed-73ddaf5abe9b", name: "Iced Flat White", nameAr: "آيس فلات وايت", category: "Coffee", price: 17, stock: 100, emoji: "🧊" },
  { id: "9c22a9ef-3cc0-5a3e-afce-10d087cf5fcc", name: "Coffee of the Day — Cold", nameAr: "قهوة اليوم بارد", category: "Coffee", price: 15, stock: 100, emoji: "🧊" },
  { id: "a24b29fa-9df0-5c34-9db4-d45acf68e28e", name: "Matcha", nameAr: "ماتشا", category: "Non-Coffee", price: 23, stock: 100, emoji: "🍵" },
  // Seasonal item added at the owner's request; not on the printed menu.
  // Price confirmed by the owner: 21 SAR..
  { id: "8acc03d6-8986-5e65-8c04-f44fbe1aff5b", name: "Hot Chocolate (Seasonal)", nameAr: "هوت شوكولاتة (موسمي)", category: "Non-Coffee", price: 21, stock: 100, emoji: "🍫" },
  { id: "db8adf40-62ff-5f7e-97d4-01e26c5a54f2", name: "Luxury Espresso", nameAr: "إسبريسو فاخر", category: "Coffee", price: 15, stock: 100, emoji: "☕" },
  { id: "2f45ea02-4723-5182-8e82-b1493956542d", name: "Espresso", nameAr: "إسبريسو", category: "Coffee", price: 11, stock: 100, emoji: "☕" },
  { id: "772598f0-3ac0-5f28-ae54-82c36c9b7784", name: "Americano", nameAr: "أمريكانو", category: "Coffee", price: 12, stock: 100, emoji: "☕" },
  { id: "b84d8013-87d5-52c8-b136-b45da5e8d764", name: "Latte", nameAr: "لاتيه", category: "Coffee", price: 17, stock: 100, emoji: "☕" },
  { id: "52750ec4-b20e-5c1e-aff7-952c678396e5", name: "Cappuccino", nameAr: "كابتشينو", category: "Coffee", price: 18, stock: 100, emoji: "☕" },
  { id: "2711db65-7986-5be3-a75f-f62843a995cb", name: "Flat White", nameAr: "فلات وايت", category: "Coffee", price: 16, stock: 100, emoji: "☕" },
  { id: "5f3909a3-e3f7-577d-9ff0-5f0ae29d8129", name: "Cortado", nameAr: "كورتادو", category: "Coffee", price: 14, stock: 100, emoji: "☕" },
  { id: "1d96f717-9b33-5fd8-8c1d-b992218aca00", name: "Spanish Latte", nameAr: "سبانيش لاتيه", category: "Coffee", price: 20, stock: 100, emoji: "☕" },
  { id: "7349a006-801a-5f96-be74-9f583e31a3ce", name: "Coffee of the Day — Hot, Large", nameAr: "قهوة اليوم حار (كبير)", category: "Coffee", price: 13, stock: 100, emoji: "☕" },
  { id: "c7c7d253-ae99-5d00-8b52-8ed5e40672ec", name: "Coffee of the Day — Hot, Small", nameAr: "قهوة اليوم حار (صغير)", category: "Coffee", price: 11, stock: 100, emoji: "☕" },
  { id: "c37f45f7-b7e5-5e6d-b313-963f915941d1", name: "Ethiopian V60 — Cold", nameAr: "V60 إثيوبي بارد", category: "Coffee", price: 20, stock: 100, emoji: "🫗" },
  { id: "2ca96c24-175a-5680-adc5-8c8807f668af", name: "Colombian V60 — Cold", nameAr: "V60 كولومبي بارد", category: "Coffee", price: 20, stock: 100, emoji: "🫗" },
  { id: "8b6d6e60-ca41-5555-9e9b-23c409ca308e", name: "Ethiopian V60 — Hot", nameAr: "V60 إثيوبي حار", category: "Coffee", price: 18, stock: 100, emoji: "🫗" },
  { id: "ca89fdef-352e-5173-bcfb-f227355e272d", name: "Colombian V60 — Hot", nameAr: "V60 كولومبي حار", category: "Coffee", price: 18, stock: 100, emoji: "🫗" },
  { id: "07666839-1ead-5888-9988-59aaf193b95f", name: "Pecan Pie", nameAr: "فطيرة البيكان", category: "Pastries", price: 25, stock: 20, emoji: "🥧" },
  { id: "51393267-7bdf-5dfa-8570-28a43ffc292f", name: "Chocolate Mousse", nameAr: "تشوكليت موس", category: "Pastries", price: 26, stock: 20, emoji: "🍫" },
  { id: "8dd1ddc0-6c4b-58f9-98cc-4bcea0024245", name: "Cookies", nameAr: "كوكيز", category: "Pastries", price: 18, stock: 20, emoji: "🍪" },
  { id: "4fd1df41-aa6c-585c-bc95-ed970b451c75", name: "Brownies (2 pieces)", nameAr: "براونيز (قطعتين)", category: "Pastries", price: 12, stock: 20, emoji: "🍫" },
  { id: "e6fc7790-5bf9-509d-9be8-5cab4eaaf63a", name: "Tiramisu", nameAr: "تيراميسو", category: "Pastries", price: 28, stock: 20, emoji: "🍰" },
  { id: "708499b9-c9f2-55b2-b349-c9a69893778c", name: "Mini Cookies (6 pieces)", nameAr: "ميني كوكيز (6 قطع)", category: "Pastries", price: 12, stock: 20, emoji: "🍪" },
  { id: "2d49b484-aeec-590b-9ab7-a6159ebffdda", name: "Mixed Berry Cheesecake", nameAr: "تشيزكيك مكس توت", category: "Pastries", price: 25, stock: 20, emoji: "🍰" },
];

export function reminderProducts(): Product[] {
  return reminderMenu.map((item) => ({
    id: item.id,
    name: item.name,
    category: item.category,
    price: item.price,
    stock: item.stock,
    barcode: "",
    emoji: item.emoji,
  }));
}

/**
 * Merge the Reminder menu + store details into POS state.
 * Existing products with the same id are updated (name/category/price/emoji)
 * but keep their current stock, so re-loading never resets inventory counts.
 * Other products (e.g. an earlier test product) and all orders are untouched.
 * Settings become SAR + 15% Saudi VAT + Cash/Card/mada; existing special
 * request presets and the item-discount toggle are preserved.
 */
export function applyReminderClient(state: State): Partial<State> {
  const existing = new Map(state.products.map((p) => [p.id, p]));
  const merged = reminderProducts().map((product) => {
    const current = existing.get(product.id);
    return current ? { ...product, stock: current.stock, barcode: current.barcode } : product;
  });
  const others = state.products.filter((p) => !reminderMenu.some((item) => item.id === p.id));
  return {
    products: [...merged, ...others],
    store: { ...state.store, ...reminderStoreDetails, owner: state.store.owner, logo: state.store.logo },
    settings: {
      ...state.settings,
      currency: "SAR",
      vatRate: SAUDI_VAT_RATE,
      paymentOptions: ["Cash", "Card", "mada"],
    },
  };
}
