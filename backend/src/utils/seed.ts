import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import User from '../models/User';
import Lead from '../models/Lead';
import Activity from '../models/Activity';
import { planSeed, SeedRefusedError } from './seedGuard';

/**
 * Demo-data CLI. Run: `npm run seed`. Never reachable over HTTP.
 * All safety rules live in seedGuard.ts (and are unit-tested there).
 */
const seed = async () => {
  const plan = planSeed();
  const uri = process.env.MONGODB_URI?.trim() || 'mongodb://localhost:27017/gigflow';

  await mongoose.connect(uri);
  console.log(`Connected to "${plan.dbName}" (${plan.isLocal ? 'local' : 'remote, confirmed'})`);

  await Promise.all([User.deleteMany({}), Lead.deleteMany({}), Activity.deleteMany({})]);

  // Plaintext here: the User pre-save hook hashes it (hashing twice breaks login).
  const admin = await User.create({ name: 'Admin User', email: 'admin@gigflow.com', password: plan.adminPassword, role: 'admin' });
  const sales = await User.create({ name: 'Sales Rep', email: 'sales@gigflow.com', password: plan.salesPassword, role: 'sales' });

  const sample = [
    { name: 'Priya Sharma', email: 'priya.sharma@example.com', status: 'Qualified', source: 'Website', notes: 'Interested in premium plan', createdBy: admin._id, assignedTo: sales._id },
    { name: 'Rahul Mehta', email: 'rahul.mehta@example.com', status: 'Contacted', source: 'Instagram', createdBy: sales._id },
    { name: 'Anita Patel', email: 'anita.patel@example.com', status: 'New', source: 'Referral', notes: 'Referred by Priya', createdBy: admin._id },
    { name: 'Vikram Singh', email: 'vikram.singh@example.com', status: 'Lost', source: 'Website', notes: 'Budget constraints', createdBy: sales._id },
    { name: 'Neha Gupta', email: 'neha.gupta@example.com', status: 'New', source: 'Instagram', createdBy: admin._id, assignedTo: sales._id },
    { name: 'Amit Kumar', email: 'amit.kumar@example.com', status: 'Contacted', source: 'Website', createdBy: sales._id },
    { name: 'Sunita Rao', email: 'sunita.rao@example.com', status: 'Qualified', source: 'Referral', notes: 'Ready to close', createdBy: admin._id, assignedTo: sales._id },
    { name: 'Deepak Joshi', email: 'deepak.joshi@example.com', status: 'New', source: 'Website', createdBy: sales._id },
    { name: 'Kavita Nair', email: 'kavita.nair@example.com', status: 'Contacted', source: 'Instagram', createdBy: admin._id },
    { name: 'Arun Krishnan', email: 'arun.krishnan@example.com', status: 'Lost', source: 'Referral', createdBy: sales._id },
  ];
  const leads = await Lead.insertMany(sample);

  const activities = leads.map((lead) => ({
    lead: lead._id,
    actor: lead.createdBy,
    action: 'created' as const,
    message: `Lead created from ${lead.source}`,
  }));
  for (const lead of leads.filter((l) => l.assignedTo)) {
    activities.push({ lead: lead._id, actor: admin._id, action: 'assigned' as never, message: 'Lead reassigned' });
  }
  await Activity.insertMany(activities);

  console.log(`Seeded 2 users, ${leads.length} leads (${leads.filter((l) => l.assignedTo).length} assigned), ${activities.length} activity entries`);
  console.log(`Logins: admin@gigflow.com / sales@gigflow.com${plan.isLocal ? ` (local demo passwords: ${plan.adminPassword} / ${plan.salesPassword})` : ' (passwords from SEED_*_PASSWORD)'}`);

  await mongoose.disconnect();
};

seed().catch(async (err) => {
  console.error(err instanceof SeedRefusedError ? `\n${err.message}\n` : err);
  await mongoose.disconnect().catch(() => undefined);
  process.exit(1);
});
