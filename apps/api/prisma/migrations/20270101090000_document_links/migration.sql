CREATE TABLE document_links (
  kind TEXT NOT NULL,
  resource_id UUID NOT NULL,
  digest TEXT NOT NULL,
  recipient_id UUID,
  expires_at TIMESTAMPTZ(3) NOT NULL,
  PRIMARY KEY (kind, resource_id),
  CHECK ((kind = 'receipt' AND recipient_id IS NULL)
      OR (kind = 'payslip' AND recipient_id IS NOT NULL))
);
CREATE UNIQUE INDEX document_links_digest_key ON document_links(digest);
