-- FTS5 virtual tables and triggers require a custom Drizzle migration.
CREATE VIRTUAL TABLE search_fts USING fts5(
  workspace_id UNINDEXED, kind UNINDEXED, source_id UNINDEXED,
  issue_key, title, body, tokenize='unicode61 remove_diacritics 2'
);
--> statement-breakpoint
INSERT INTO search_fts
  SELECT w.id, 'doc', d.id, NULL, d.title, d.body
  FROM organization w JOIN doc d ON d.workspace_id = w.id WHERE d.kind = 'doc'
  UNION ALL
  SELECT w.id, 'issue', i.id, i.key, i.title, i.body
  FROM organization w JOIN issue i ON i.workspace_id = w.id
  UNION ALL
  SELECT w.id, 'comment', c.id, NULL, NULL, c.body
  FROM organization w JOIN comment c ON c.workspace_id = w.id;
--> statement-breakpoint
CREATE TRIGGER search_doc_insert AFTER INSERT ON doc BEGIN
  INSERT INTO search_fts SELECT new.workspace_id, 'doc', new.id, NULL, new.title, new.body WHERE new.kind = 'doc';
END;
--> statement-breakpoint
CREATE TRIGGER search_doc_update AFTER UPDATE OF title, body, kind ON doc BEGIN
  DELETE FROM search_fts WHERE workspace_id = old.workspace_id AND kind = 'doc' AND source_id = old.id;
  INSERT INTO search_fts SELECT new.workspace_id, 'doc', new.id, NULL, new.title, new.body WHERE new.kind = 'doc';
END;
--> statement-breakpoint
CREATE TRIGGER search_doc_delete AFTER DELETE ON doc BEGIN
  DELETE FROM search_fts WHERE workspace_id = old.workspace_id AND kind = 'doc' AND source_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_issue_insert AFTER INSERT ON issue BEGIN
  INSERT INTO search_fts SELECT new.workspace_id, 'issue', new.id, new.key, new.title, new.body;
END;
--> statement-breakpoint
CREATE TRIGGER search_issue_update AFTER UPDATE OF key, title, body ON issue BEGIN
  DELETE FROM search_fts WHERE workspace_id = old.workspace_id AND kind = 'issue' AND source_id = old.id;
  INSERT INTO search_fts SELECT new.workspace_id, 'issue', new.id, new.key, new.title, new.body;
END;
--> statement-breakpoint
CREATE TRIGGER search_issue_delete AFTER DELETE ON issue BEGIN
  DELETE FROM search_fts WHERE workspace_id = old.workspace_id AND kind = 'issue' AND source_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER search_comment_insert AFTER INSERT ON comment BEGIN
  INSERT INTO search_fts SELECT new.workspace_id, 'comment', new.id, NULL, NULL, new.body;
END;
--> statement-breakpoint
CREATE TRIGGER search_comment_update AFTER UPDATE OF body ON comment BEGIN
  DELETE FROM search_fts WHERE workspace_id = old.workspace_id AND kind = 'comment' AND source_id = old.id;
  INSERT INTO search_fts SELECT new.workspace_id, 'comment', new.id, NULL, NULL, new.body;
END;
--> statement-breakpoint
CREATE TRIGGER search_comment_delete AFTER DELETE ON comment BEGIN
  DELETE FROM search_fts WHERE workspace_id = old.workspace_id AND kind = 'comment' AND source_id = old.id;
END;
