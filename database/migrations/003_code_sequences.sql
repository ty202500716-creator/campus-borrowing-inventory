-- 003_code_sequences.sql
-- Human-readable, collision-free document numbers (REQ-2026-00001, TXN-..., RET-...).
CREATE SEQUENCE request_code_seq;
CREATE SEQUENCE transaction_code_seq;
CREATE SEQUENCE return_code_seq;
