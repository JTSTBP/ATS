const fs = require("node:fs"),
  f = fs.promises,
  path = require("node:path"),
  crypto = require("node:crypto");
const { pipeline } = require("node:stream/promises"),
  z = require("node:zlib");
const { BSON } = require("mongoose").mongo;
const magic = Buffer.from("JTATS4A1");
const filePattern = /^ats-\d{13}-[a-f0-9]{12}\.vault$/;
function config() {
  const folder = process.env.ATS_BACKUP_DIR || "",
    key = Buffer.from(process.env.ATS_BACKUP_KEY || "", "base64");
  if (!path.isAbsolute(folder) || key.length !== 32) return null;
  if (
    [
      path.resolve(__dirname, ".."),
      path.resolve(__dirname, "../../Frontend"),
    ].some(
      (p) =>
        !path.relative(p, folder).startsWith("..") &&
        !path.isAbsolute(path.relative(p, folder)),
    )
  )
    return null;
  return { folder, key };
}
function frame(row) {
  const b = BSON.serialize(row);
  if (b.length > 18 * 1024 * 1024) throw Error("Oversize record");
  return b;
}
async function* chunks(stream) {
  for await (const data of stream)
    for (let n = 0; n < data.length; n += 524288)
      yield frame({ chunk: data.subarray(n, n + 524288) });
}
async function* files(dir, root = dir) {
  for (const entry of await f.readdir(dir, { withFileTypes: true })) {
    const filename = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) throw Error("Unsupported linked upload");
    if (entry.isDirectory()) yield* files(filename, root);
    else if (entry.isFile()) {
      yield frame({
        file:
          "uploads/" + path.relative(root, filename).split(path.sep).join("/"),
      });
      yield* chunks(fs.createReadStream(filename));
    }
  }
}
async function* dump(connections, { uploads, cloud }) {
  yield frame({ format: 1, created: new Date(), cloud: !!cloud });
  for (const [source, db] of Object.entries(connections)) {
    const tables = await db.listCollections({ type: "collection" }).toArray();
    for (const t of tables) {
      if (t.name.startsWith("system.")) continue;
      const collection = db.collection(t.name);
      yield frame({
        source,
        table: t.name,
        indexes: await collection.indexes(),
        options: t.options || {},
      });
      for await (const row of collection.find(
        {},
        { raw: true, batchSize: 100 },
      ))
        yield frame({ document: row });
    }
  }
  if (uploads && fs.existsSync(uploads)) yield* files(uploads);
  if (cloud) {
    const { s3, Bucket } = cloud;
    let token;
    do {
      const page = await s3
        .listObjectsV2({ Bucket, ContinuationToken: token })
        .promise();
      for (const obj of page.Contents) {
        if (obj.Key.endsWith("/")) continue;
        yield frame({ file: "cloud/" + obj.Key });
        yield* chunks(
          s3
            .getObject({ Bucket, Key: obj.Key, IfMatch: obj.ETag })
            .createReadStream(),
        );
      }
      token = page.NextContinuationToken;
    } while (token);
  }
  yield frame({ end: true });
}
async function save(connections, options = {}) {
  const { folder, key } = config() || {};
  if (!folder) throw Error("Backup not configured");
  await f.mkdir(folder, { recursive: true, mode: 0o700 });
  const name =
    "ats-" +
    Date.now() +
    "-" +
    crypto.randomBytes(6).toString("hex") +
    ".vault";
  const target = path.join(folder, name),
    tmp = target + ".partial";
  const nonce = crypto.randomBytes(12),
    cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
  await f.writeFile(tmp, Buffer.concat([magic, nonce]), {
    flag: "wx",
    mode: 0o600,
  });
  try {
    await pipeline(
      dump(connections, options),
      z.createGzip(),
      cipher,
      fs.createWriteStream(tmp, { flags: "a" }),
    );
    await f.appendFile(tmp, cipher.getAuthTag());
    const stats = await inspect(tmp, key);
    await f.rename(tmp, target);
    return { name, ...stats };
  } catch (e) {
    await f.unlink(tmp).catch(() => {});
    throw e;
  }
}
async function inspect(filename, key, dest, output) {
  const handle = await f.open(filename, "r");
  let file;
  try {
    const size = (await handle.stat()).size,
      head = Buffer.alloc(20),
      tag = Buffer.alloc(16);
    if (size <= 36) throw Error("Invalid archive");
    await handle.read(head, 0, 20, 0);
    await handle.read(tag, 0, 16, size - 16);
    if (!head.subarray(0, 8).equals(magic)) throw Error("Wrong archive format");
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      key,
      head.subarray(8),
    );
    decipher.setAuthTag(tag);
    const stats = { documents: 0, collections: 0, files: 0, sources: [] };
    await pipeline(
      fs.createReadStream(filename, { start: 20, end: size - 17 }),
      decipher,
      z.createGunzip(),
      async (stream) => {
        let data = Buffer.alloc(0),
          table,
          ended = false,
          first = true;
        for await (const piece of stream) {
          data = data.length ? Buffer.concat([data, piece]) : piece;
          while (data.length >= 4) {
            const length = data.readInt32LE();
            if (length < 5 || length > 18 * 1024 * 1024 || ended)
              throw Error("Invalid frame");
            if (data.length < length) break;
            const row = BSON.deserialize(data.subarray(0, length), {
              promoteBuffers: true,
            });
            data = data.subarray(length);
            if (first) {
              if (row.format !== 1) throw Error("Unsupported backup");
              first = false;
              stats.cloud = row.cloud;
              continue;
            }
            if (row.table) {
              if (
                !["primary", "sourcing"].includes(row.source) ||
                row.table.startsWith("system.")
              )
                throw Error("Invalid collection");
              if (!stats.sources.includes(row.source))
                stats.sources.push(row.source);
              stats.collections++;
              if (dest) {
                table = await dest[row.source].createCollection(
                  row.table,
                  row.options,
                );
                const indexes = row.indexes
                  .filter((i) => i.name !== "_id_")
                  .map(({ v, ns, ...rest }) => rest);
                if (indexes.length) await table.createIndexes(indexes);
              }
            } else if (row.document) {
              const doc = BSON.deserialize(row.document, {
                promoteValues: false,
              });
              stats.documents++;
              if (dest) await table.insertOne(doc);
            } else if (row.file) {
              if (
                !/^(uploads|cloud)\//.test(row.file) ||
                row.file
                  .split(/[\\/]/)
                  .some((x) => !x || x === "." || x === ".." || x.includes(":"))
              )
                throw Error("Invalid file path");
              stats.files++;
              if (output) {
                await file?.close();
                const destFile = path.join(output, row.file);
                await f.mkdir(path.dirname(destFile), {
                  recursive: true,
                  mode: 0o700,
                });
                file = await f.open(destFile, "wx", 0o600);
              }
            } else if (row.chunk) {
              if (output) await file.writeFile(row.chunk);
            } else if (row.end) ended = true;
            else throw Error("Unexpected frame");
          }
        }
        if (first || !ended || data.length) throw Error("Incomplete archive");
      },
    );
    return stats;
  } finally {
    await file?.close();
    await handle.close();
  }
}
async function read(name, dest, output) {
  const cfg = config();
  if (!cfg || !filePattern.test(name)) throw Error("Invalid archive");
  const filename = path.join(cfg.folder, name);
  if (!(await f.lstat(filename)).isFile()) throw Error("Invalid archive");
  const stats = await inspect(filename, cfg.key);
  if (!dest) return stats;
  for (const k of stats.sources) {
    if (
      !dest[k] ||
      !/^jt_restore_[a-z0-9_]+$/.test(dest[k].databaseName) ||
      (await dest[k].listCollections().toArray()).length
    )
      throw Error("Recovery target must be new and empty");
  }
  await f.mkdir(output, { mode: 0o700 });
  return inspect(filename, cfg.key, dest, output);
}
async function list() {
  const cfg = config();
  if (!cfg || !fs.existsSync(cfg.folder)) return [];
  return (await f.readdir(cfg.folder))
    .filter((x) => filePattern.test(x))
    .sort()
    .reverse();
}
module.exports = { config, save, read, list };
