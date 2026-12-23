// The run of these tests may itself be reported to Orangebeard. The listener under test must not see those settings.
for (const name of Object.keys(process.env)) {
  if (name.startsWith('ORANGEBEARD_')) delete process.env[name];
}
