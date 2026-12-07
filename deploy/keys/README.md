# Keeping the master key out of plain configuration

`KB_SECRET_KEY` (32 random bytes, base64) encrypts every stored credential: model API keys, plugin tokens, sign-in app
secrets, authenticator seeds and the audit signing key. Instead of writing it into the environment, set
`KB_SECRET_KEY_COMMAND` to a command that **prints** the key. The server runs it once at startup
(`secret/KeyCommand.java`): no shell (pipes and `$VARS` are not expanded; quote paths with spaces), 30 seconds at most,
exit code 0 required, output trimmed and never logged. If it fails, the server does not start. `KB_SECRET_KEY_PREVIOUS`
still works for rotation (docs/operations.md).

## Windows DPAPI

```powershell
# Once, as the Windows account the server runs under (or -Scope LocalMachine for any account on this computer):
powershell -NoProfile -File deploy\keys\dpapi-wrap.ps1 -OutFile C:\KnowledgeBridge\key.dpapi
# To move the current key instead of making a new one, pipe it in with -FromStdin.
```

Then set `KB_SECRET_KEY_COMMAND=powershell -NoProfile -File C:\KnowledgeBridge\deploy\keys\dpapi-unwrap.ps1 C:\KnowledgeBridge\key.dpapi`
and remove `KB_SECRET_KEY`. The file opens only for that account (or computer). Back up the key itself separately
(the secrets bundle), because a reinstalled Windows cannot open the DPAPI file.

If the PowerShell execution policy refuses scripts, have the administrator sign them or allow them for this folder
under your organisation's policy (`Get-ExecutionPolicy -List`). Do not bypass the policy per command.

## Other Key Stores

Each prints the base64 key. Use a wrapper script when the tool needs a pipe.

| Store | Set up once | `KB_SECRET_KEY_COMMAND` |
| --- | --- | --- |
| HashiCorp Vault (KV v2) | `vault kv put secret/knowledgebridge key=<base64 key>`; a policy that lets the server's identity read only this path | `vault kv get -field=key secret/knowledgebridge` |
| AWS KMS (data key) | `aws kms generate-data-key --key-id alias/knowledgebridge --key-spec AES_256 --query CiphertextBlob --output text` and save the base64-decoded blob as `key.kms` | `aws kms decrypt --ciphertext-blob fileb:///etc/kb/key.kms --query Plaintext --output text` |
| Azure Key Vault (secret) | `az keyvault secret set --vault-name <vault> --name kb-secret-key --value <base64 key>`; the server's managed identity gets "Key Vault Secrets User" | `az keyvault secret show --vault-name <vault> --name kb-secret-key --query value -o tsv` |
| Google Secret Manager | `gcloud secrets create kb-secret-key --data-file=-` | `gcloud secrets versions access latest --secret=kb-secret-key` |

With AWS KMS the decrypted data key is the 32 raw bytes, and `--output text` prints them base64-encoded: exactly the
format the server expects. Sign the CLI in with the machine's role (instance profile, managed identity), never with a
stored access key.

## Code Integration

For a key that must never leave the key service (envelope decryption on every use, an HSM), implement
`secret/KeyProvider.java` as a Spring bean marked `@Primary`. `SecretCipher`, rotation (`secret/SecretRewrap.java`)
and every caller stay as they are.

## Tests

`backend/src/test/java/com/knowledgebridge/secret/KeyCommandTest.java` runs a stand-in key tool: the printed key becomes
the current key, and a failing or missing command stops startup without showing its output.
