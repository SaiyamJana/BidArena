import "dotenv/config";
import mongoose from "mongoose"; import bcrypt from "bcryptjs";
import { createApp } from "./lib/app.js";
const { MONGODB_URI, JWT_SECRET, CLIENT_ORIGIN, PORT = 3000 } = process.env;
if (!MONGODB_URI || !JWT_SECRET) throw new Error("Set MONGODB_URI and JWT_SECRET in .env");
await mongoose.connect(MONGODB_URI);
const Organizer = mongoose.model("Organizer", new mongoose.Schema({ _id: String, user: String, hash: String, v: Number }));
const Auction = mongoose.model("Auction", new mongoose.Schema({ _id: String, data: Object }, { minimize: false }));
let organizer = await Organizer.findById("organizer").lean();
organizer ??= (await Organizer.create({ _id: "organizer", user: "saiyam", hash: bcrypt.hashSync("1234", 10), v: 0 })).toObject();
const auctions = (await Auction.find().sort({ _id: 1 }).lean()).map(d => d.data);
async function persist(db) {
  await Organizer.replaceOne({ _id: "organizer" }, db.organizer);
  await Auction.deleteMany({ _id: { $nin: db.auctions.map(a => a.id) } });
  for (const a of db.auctions.slice(-1)) await Auction.replaceOne({ _id: a.id }, { data: a }, { upsert: true });
}
createApp({ db: { organizer, auctions }, persist, secret: JWT_SECRET, origin: CLIENT_ORIGIN, root: import.meta.dirname })
  .server.listen(PORT, () => console.log("Auction server on http://localhost:" + PORT));
