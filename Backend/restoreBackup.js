// Run offline with an isolated MongoDB account. No production write path.
const { MongoClient } = require("mongoose").mongo;
const { read } = require("./services/recoveryBackup");
const path = require("node:path");
async function run() {
  const [name, action] = process.argv.slice(2);
  if (action !== "--restore") {
    console.log(await read(name));
    return;
  }
  if (
    !process.env.ATS_RESTORE_URI ||
    [process.env.MONGO_URI, process.env.SOURCING_MONGO_URI].includes(
      process.env.ATS_RESTORE_URI,
    )
  )
    throw Error("Separate destination required");
  const client = new MongoClient(process.env.ATS_RESTORE_URI);
  const prefix = "jt_restore_" + Date.now();
  try {
    await client.connect();
    const output = path.resolve(
      process.env.ATS_RESTORE_DIR || process.cwd(),
      prefix,
    );
    const stats = await read(
      name,
      {
        primary: client.db(prefix + "_primary"),
        sourcing: client.db(prefix + "_sourcing"),
      },
      output,
    );
    console.log("Recovered to isolated databases and directory", prefix, stats);
  } finally {
    await client.close();
  }
}
run().catch((e) => {
  console.error(
    "Recovery unsuccessful. Verify key, archive and empty destination.",
    e.name,
    e.code,
  );
  process.exitCode = 1;
});
