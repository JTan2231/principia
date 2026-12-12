# Filesystem operations

The native modules in this directory read files, publish complete files and
coordinate access. A file owner selects the path and the operation. The
feature decides when to use the owner.

For example, a discussion update uses the same lock for all desktop
instances that share the file.

```ts
await withLock(path, async () => {
  const records = await readRecords(path);
  await writePrivateJson(path, update(records));
});
```

See the [file ownership index](ownership.md) for the interface to use.
See [discussion storage](../main/draft-discussions.ts) for the complete
operation and [desktop shutdown](../docs/runtime.md#desktop-process) for
the order in which the owners close.

## Select an operation

- Use [readRegular](read.ts) for a regular file. It rejects a symbolic link
  at the last path component. Supply `maxBytes` to limit the read to the
  inspected size. Use `withRegularFile` for a stream or metadata. Finish
  the read in the callback. The helper closes the handle.
- Use [path checks](paths.ts) to compare physical files or resolve the
  nearest existing parent. Check the result against the roots that the
  owner permits. A path comparison alone does not grant access.
- Use [createFile](write.ts) to claim an unused name. It links a complete
  adjacent file and reports `EEXIST` for an occupied name. Use
  `replaceFile` to rename a complete file into place. Supply a mode to
  set exact permissions. Omit it to apply the process umask to `0666`.
  A verification callback runs just before replacement.
- Use [writePrivateFile](write.ts) for private data. It creates missing
  directories with mode `0700` and publishes the file with mode `0600`.
  Use [temporaryDirectory](directories.ts) for a private scratch directory.
  Remove only the directory that the operation allocated.
- Handle `ENOENT` where the file owner defines an absent value. Report
  other read errors to the caller. The owner selects the decoder and
  decides how to handle an invalid record.

## Coordinate access

Use [FileSequence](sequence.ts) for work that must run in order inside one
process. Use the destination as the key. Each caller receives its own
result or error. Other keys can proceed independently. Call `flush(key)`
before a read that needs earlier writes. Call `close()` to stop new work
and wait for accepted operations.

Use [withLock](lock.ts) when several processes can change the same
resource. Select a key that covers the full operation. For example, a
configuration commit changes the checkout's Git index. Its key is the
physical checkout directory.

1. Acquire the lock before you read the state used for the change.
2. Read the current state and check that the change still applies.
3. Publish the change or complete recovery inside the callback.
4. Return from the callback to release the lock.

The lock uses an exclusive SQLite transaction. A busy lock waits
asynchronously unless the owner supplies a message for an immediate
failure. Use `withExclusiveLock` when another application already defines
the lock file. The operating system releases the lock on process exit.
Keep the database in place while a process can use it.

The lock coordinates callers that use the same key. External programs can
still edit a file. Keep the owner's revision and identity checks. A rename
publishes one file atomically. A group of files needs its own recovery
procedure.
