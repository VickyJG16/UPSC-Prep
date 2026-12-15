// Saves and loads your chapters in MongoDB Atlas.
// Secrets live in Netlify environment variables, never in the web page.
const { MongoClient } = require('mongodb');

let client;
async function chapters() {
  if (!client) {
    client = new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 3 });
    await client.connect();
  }
  return client.db(process.env.MONGODB_DB || 'ncert_samajh').collection('chapters');
}

const H = { 'Content-Type': 'application/json' };
const send = (statusCode, obj) => ({ statusCode, headers: H, body: JSON.stringify(obj) });

exports.handler = async (event) => {
  const secret = process.env.SYNC_SECRET;
  if (!secret || (event.headers['x-sync-secret'] || '') !== secret) {
    return send(401, { error: 'Wrong or missing passcode.' });
  }
  if (!process.env.MONGODB_URI) return send(500, { error: 'MONGODB_URI is not set on the server.' });
  try {
    const col = await chapters();
    if (event.httpMethod === 'GET') {
      const docs = await col.find({}).toArray();
      return send(200, { chapters: docs.map((d) => ({ id: d._id, u: d.u, data: d.data })) });
    }
    if (event.httpMethod === 'POST') {
      const b = JSON.parse(event.body || '{}');
      for (const c of b.chapters || []) {
        try {
          // only overwrite when the incoming copy is newer
          await col.updateOne(
            { _id: c.id, $or: [{ u: { $lt: c.u } }, { u: { $exists: false } }] },
            { $set: { u: c.u, data: c.data } },
            { upsert: true }
          );
        } catch (e) {
          if (e.code !== 11000) throw e; // 11000 = a newer copy already exists
        }
      }
      if ((b.del || []).length) await col.deleteMany({ _id: { $in: b.del } });
      return send(200, { ok: true });
    }
    return send(405, { error: 'Method not allowed.' });
  } catch (e) {
    return send(500, { error: 'Database error: ' + e.message });
  }
};
