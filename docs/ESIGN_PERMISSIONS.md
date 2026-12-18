# Permissions

| Capability | Admin | Finance | Other ATS roles | External |
|---|---|---|---|---|
| Dashboard, contact lookup, drafts, templates, send, remind, document history and downloads | Yes | Yes | No | No |
| Cancel | Yes | Only if enabled by Admin | No | No |
| Settings, authorized addresses and global audit log | Yes | No | No | No |
| Permanent deletion | No | No | No | No |
| Access the assigned document and submit assigned fields | With invitation and OTP | With invitation and OTP | With invitation and OTP | With invitation and OTP |
| Check a file | Reference and SHA-256 required for everyone | Same | Same | Same |

ATS bearer authentication reloads the user. The signing service then checks enabled status and exact designation, ignoring isAdmin. Account creation, updates, disable and deletion now require an enabled Admin. Directory reads require login and exclude app passwords and Microsoft mail state. The user provider waits for authentication. Validate these changes against existing account-management clients before release. The independent public API does not grant staff access. There is no additional employee login.
