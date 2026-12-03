# <project-name>

## Stack
- Language: <e.g. Python 3.12, Node.js 20, Rust 1.75>
- Framework: <e.g. FastAPI, Express, Actix>
- Database: <e.g. BigQuery, Postgres, SQLite>
- Dependency cache path: <e.g. `node_modules/`, `.venv/lib/python3.12/site-packages/`, `~/.cargo/registry/src/`> — used by the inspect-over-execute rule for `Read`/`Grep` on installed library source.
- <Other critical dependencies>

## Key rules
- <non-negotiable constraint — e.g. "all data access must be tenant-scoped">

## Verification commands
```bash
<test command>   # unit tests
<lint command>   # lint
<type command>   # type check
```

## Required tooling
<MCPs your project depends on; e.g. context7 for stack documentation>
