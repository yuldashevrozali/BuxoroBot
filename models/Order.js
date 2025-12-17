const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  from: { type: String, required: true },
  to: { type: String, required: true },
  passengers: { type: String, required: true },
  phone: { type: String, required: true },
  time: { type: String, required: true },
  status: { type: String, enum: ['open', 'taken'], default: 'open' },
  clientId: { type: Number, required: true },
  takenBy: { type: Number } // optional
});

module.exports = mongoose.model('Order', orderSchema);