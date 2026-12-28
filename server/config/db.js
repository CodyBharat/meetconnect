const mongoose = require("mongoose");

// Connect to MongoDB using the URI from .env
async function connectDB() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log("MongoDB connected");
}

module.exports = connectDB;
