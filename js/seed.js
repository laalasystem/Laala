// Starting groups (categories) for each business type, added once when a business is first set up.
// The owner adds their own products and prices afterwards (or imports them).
export const STARTER = {
  restaurant:  { cats: [['Starters', 'Food'], ['Main meals', 'Food'], ['Sides', 'Food'], ['Soft drinks', 'Drinks'], ['Beer', 'Drinks'], ['Spirits', 'Drinks']], tables: 8 },
  bar:         { cats: [['Beer', 'Drinks'], ['Spirits', 'Drinks'], ['Wine', 'Drinks'], ['Soft drinks', 'Drinks'], ['Snacks', 'Food']], tables: 6 },
  lodge:       { cats: [['Rooms', 'Rooms'], ['Meals', 'Food'], ['Drinks', 'Drinks']], tables: 0 },
  hotel:       { cats: [['Rooms', 'Rooms'], ['Restaurant', 'Food'], ['Bar', 'Drinks']], tables: 8 },
  shop:        { cats: [['Food items', 'Products'], ['Drinks', 'Products'], ['Household', 'Products'], ['Phone and cards', 'Products'], ['Other', 'Products']], tables: 0 },
  supermarket: { cats: [['Rice, flour and grains', 'Products'], ['Oil and cooking', 'Products'], ['Drinks', 'Products'], ['Toiletries', 'Products'], ['Cleaning', 'Products'], ['Baby', 'Products'], ['Other', 'Products']], tables: 0 },
  salon:       { cats: [['Hair', 'Services'], ['Braids', 'Services'], ['Barbing', 'Services'], ['Nails', 'Services'], ['Hair products', 'Products']], tables: 0 },
  phoneshop:   { cats: [['Phones', 'Products'], ['Tablets', 'Products'], ['Accessories', 'Products'], ['Chargers and cables', 'Products'], ['Scratch cards', 'Products'], ['Parts', 'Products']], tables: 0 },
  momo:        { cats: [['Scratch cards', 'Products'], ['SIM cards', 'Products'], ['Phone accessories', 'Products'], ['Other', 'Products']], tables: 0 },
  hardware:    { cats: [['Cement and blocks', 'Products'], ['Rods and iron', 'Products'], ['Zinc and roofing', 'Products'], ['Nails and wire', 'Products'], ['Paint', 'Products'], ['Plumbing', 'Products'], ['Electrical', 'Products'], ['Tools', 'Products']], tables: 0 },
  bakery:      { cats: [['Bread', 'Products'], ['Cakes and pastries', 'Products'], ['Snacks', 'Products'], ['Drinks', 'Products']], tables: 0 },
  water:       { cats: [['Sachet water', 'Products'], ['Bottled water', 'Products'], ['Dispenser water', 'Products'], ['Ice', 'Products']], tables: 0 },
  hall:        { cats: [['Drinks', 'Products'], ['Decorations', 'Products'], ['Other', 'Products']], tables: 0 },
  church:      { cats: [['Books and Bibles', 'Products'], ['Music and media', 'Products'], ['Other', 'Products']], tables: 0 },
  boutique:    { cats: [['Dresses', 'Products'], ['Tops and shirts', 'Products'], ['Trousers and jeans', 'Products'], ['Shoes', 'Products'], ['Bags and accessories', 'Products'], ['Children', 'Products'], ['Other', 'Products']], tables: 0 },
  pharmacy:    { cats: [['Pain and fever', 'Products'], ['Antibiotics', 'Products'], ['Malaria', 'Products'], ['Vitamins', 'Products'], ['Baby care', 'Products'], ['First aid', 'Products'], ['Other', 'Products']], tables: 0 },
};
