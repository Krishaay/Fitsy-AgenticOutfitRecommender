import dns from "dns";
// Force Google DNS — local resolver (172.31.1.6) cannot resolve Atlas SRV records.
if (process.env.NODE_ENV !== "production") {
  dns.setServers(["8.8.8.8", "8.8.4.4"]);
}

import mongoose from "mongoose";

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGO_URI);

    console.log(`Mongo connected: ${conn.connection.host}`);
  } catch (error) {
    console.error("Db connection failed");
    console.error(error.message);
    process.exit(1);
  }
};

export default connectDB;