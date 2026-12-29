const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const backup = require('../services/recoveryBackup')

test('backup rejects invalid configuration, wrong keys, altered files and unsafe paths', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'ats-recovery-'))
  t.after(() => fs.rm(folder,{recursive:true,force:true}))
  process.env.ATS_BACKUP_DIR = folder
  process.env.ATS_BACKUP_KEY = 'invalid'
  assert.equal(backup.config(),null)
  const key = crypto.randomBytes(32).toString('base64')
  process.env.ATS_BACKUP_KEY = key
  const uploads = path.join(folder,'sample')
  await fs.mkdir(uploads)
  await fs.writeFile(path.join(uploads,'sample.txt'),'test payload')
  const {name,files} = await backup.save({}, {uploads})
  assert.equal(files,1)
  assert.deepEqual(await backup.list(),[name])
  await assert.rejects(backup.read('../'+name))
  process.env.ATS_BACKUP_KEY = crypto.randomBytes(32).toString('base64')
  await assert.rejects(backup.read(name))
  process.env.ATS_BACKUP_KEY = key
  assert.equal((await backup.read(name)).files,1)
  await fs.appendFile(path.join(folder,name),'changed')
  await assert.rejects(backup.read(name))
})
