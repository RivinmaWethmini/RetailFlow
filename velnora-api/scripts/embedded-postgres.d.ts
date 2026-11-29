declare module "embedded-postgres" {
  interface EmbeddedPostgresOptions {
    databaseDir?: string;
    user?: string;
    password?: string;
    port?: number;
    persistent?: boolean;
    initdbFlags?: string[];
  }

  interface PgQueryResult {
    rows: Array<Record<string, unknown>>;
    rowCount: number | null;
  }

  interface PgClientLike {
    connect(): Promise<void>;
    query(text: string, values?: unknown[]): Promise<PgQueryResult>;
    end(): Promise<void>;
  }

  export default class EmbeddedPostgres {
    constructor(options?: EmbeddedPostgresOptions);
    initialise(): Promise<void>;
    start(): Promise<void>;
    stop(): Promise<void>;
    createDatabase(name: string): Promise<void>;
    dropDatabase(name: string): Promise<void>;
    getPgClient(database?: string, host?: string): PgClientLike;
  }
}
