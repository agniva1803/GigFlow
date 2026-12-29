import mongoose from 'mongoose';

// Strip query operators ($ne, $gt, ...) from any object used as a filter
// value, so `{ email: { "$ne": null } }` from a request body can never turn
// into an operator-injection query. Defence in depth: validators run first.
mongoose.set('sanitizeFilter', true);

const connectDB = async (uri: string): Promise<void> => {
  const conn = await mongoose.connect(uri);
  console.log(`MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
};

export default connectDB;
