const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  telegramId: { type: Number, unique: true, required: true },
  username: { type: String },
  phone: { type: String },
  role: { type: String, enum: ['user', 'driver'], default: 'user' },
  balance: { type: Number, default: 0 },
  takenOrders: { type: Number, default: 0 },
  offeredOrders: { type: Number, default: 0 },
  blocked: { type: Boolean, default: false },
  orderFrom: { type: String },
  orderTo: { type: String },
  orderPassengers: { type: String },
  orderPhone: { type: String }
});

module.exports = mongoose.model('User', userSchema);