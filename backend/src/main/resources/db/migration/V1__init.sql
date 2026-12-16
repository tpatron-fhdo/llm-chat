CREATE TABLE conversation (
    id          UUID PRIMARY KEY,
    title       VARCHAR(200) NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE message (
    id               UUID PRIMARY KEY,
    conversation_id  UUID        NOT NULL REFERENCES conversation (id) ON DELETE CASCADE,
    seq              BIGINT      GENERATED ALWAYS AS IDENTITY,
    role             VARCHAR(20) NOT NULL CHECK (role IN ('USER', 'ASSISTANT', 'SYSTEM')),
    content          TEXT        NOT NULL,
    status           VARCHAR(20) NOT NULL DEFAULT 'COMPLETE',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_message_conversation_seq ON message (conversation_id, seq);
CREATE INDEX idx_conversation_updated ON conversation (updated_at DESC);
