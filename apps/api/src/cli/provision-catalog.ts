import 'reflect-metadata';

process.stderr.write(
  'Catalog provisioning CLI is disabled: operator authentication is not implemented, so --actor-user-id cannot be trusted.\\n',
);
process.exitCode = 1;
