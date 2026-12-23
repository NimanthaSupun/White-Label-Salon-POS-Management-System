BEGIN;
CREATE TABLE tax_policies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 effective_at timestamptz(3) NOT NULL UNIQUE CHECK (isfinite(effective_at)),
 mode text NOT NULL CHECK (mode IN ('NONE','INCLUSIVE','EXCLUSIVE')),
 rate numeric(7,4) NOT NULL CHECK (rate BETWEEN 0 AND 100 AND (mode <> 'NONE' OR rate=0)),
 classifications jsonb NOT NULL CHECK (jsonb_typeof(classifications)='object'),
 basis text NOT NULL DEFAULT 'AFTER_DISCOUNTS_V1' CHECK (basis='AFTER_DISCOUNTS_V1')
);
CREATE FUNCTION protect_tax_policy() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Tax policy versions are immutable' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER protect_tax_policy BEFORE UPDATE OR DELETE ON tax_policies
 FOR EACH ROW EXECUTE FUNCTION protect_tax_policy();

ALTER TABLE sale_lines ADD COLUMN tax_class text CHECK (tax_class IN ('TAXABLE','EXEMPT','NON_TAXABLE')),
 ADD COLUMN tax_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax_amount>=0);
ALTER TABLE sales ADD COLUMN tax_policy_id uuid REFERENCES tax_policies(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 ADD COLUMN tax_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax_amount>=0),
 ADD COLUMN tax_added numeric(14,2) NOT NULL DEFAULT 0 CHECK (tax_added>=0),
 DROP CONSTRAINT sales_bill_discount_details;
ALTER TABLE sales ALTER COLUMN gross_subtotal SET EXPRESSION AS
 (total - tax_added + item_discount_total + bill_discount_amount),
    ADD CONSTRAINT sales_bill_discount_details CHECK (
        num_nonnulls(bill_discount_kind, bill_discount_value, bill_discount_reason,
                     bill_discount_by_user_id, bill_discount_at)
            = CASE WHEN bill_discount_amount = 0 THEN 0 ELSE 5 END
        AND (bill_discount_amount = 0 OR (
            bill_discount_value > 0
            AND bill_discount_reason !~ '(^[[:space:]]|[[:space:]]$|[[:cntrl:]])'
            AND char_length(bill_discount_reason) >= 3
            AND isfinite(bill_discount_at)
            AND CASE bill_discount_kind
                WHEN 'FIXED_AMOUNT' THEN bill_discount_value = bill_discount_amount
                -- Once posted, payable less added tax + bill discount is the post-item base.
                WHEN 'PERCENTAGE' THEN bill_discount_value <= 100 AND (
                    status = 'DRAFT' OR bill_discount_amount =
                        round((total - tax_added + bill_discount_amount) * bill_discount_value * 0.01, 2)
                )
            END
        ))
    );

CREATE OR REPLACE FUNCTION reconcile_posted_sale() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    items record;
    policy tax_policies%ROWTYPE;
    tendered numeric;
BEGIN
    SELECT * INTO policy FROM tax_policies WHERE effective_at <= NEW.posted_at
        ORDER BY effective_at DESC LIMIT 1;
    IF policy.id IS DISTINCT FROM NEW.tax_policy_id OR EXISTS (
      SELECT 1 FROM sale_lines l WHERE l.sale_id=NEW.id AND (
        l.tax_class IS DISTINCT FROM (policy.classifications ->>
          CASE WHEN l.service_id IS NULL THEN 'product:'||l.product_id ELSE 'service:'||l.service_id END)
        OR (policy.mode IN ('INCLUSIVE','EXCLUSIVE') AND l.tax_class IS NULL)
        OR l.tax_amount IS DISTINCT FROM CASE WHEN l.tax_class='TAXABLE' THEN
          round((l.net_amount * policy.rate)::numeric(36,18) / (CASE WHEN policy.mode='INCLUSIVE' THEN 100+policy.rate ELSE 100 END),2)
          ELSE 0 END
      )
    ) THEN RAISE EXCEPTION 'Invalid tax snapshot' USING ERRCODE='23514'; END IF;
    SELECT sum(l.tax_amount) AS taxes, count(*) AS line_count, count(l.unit_price) AS priced_count,
           count(l.product_id) AS retail_count, count(m.id) AS movement_count,
           sum(l.gross_amount) AS gross, sum(l.net_amount) AS net,
           sum(l.item_discount_amount) AS item_discount,
           sum(l.allocated_bill_discount) AS bill_discount
    INTO items
    FROM sale_lines l
    LEFT JOIN stock_movements m ON m.sale_line_id = l.id
        AND m.product_id = l.product_id AND m.location_id = l.stock_location_id
    WHERE l.sale_id = NEW.id;

    SELECT coalesce(sum(amount), 0) INTO tendered FROM payments WHERE sale_id = NEW.id;
    IF items.line_count = 0 OR items.priced_count <> items.line_count
        OR items.retail_count <> items.movement_count
        OR items.gross IS DISTINCT FROM NEW.gross_subtotal
        OR items.item_discount IS DISTINCT FROM NEW.item_discount_total
        OR items.bill_discount IS DISTINCT FROM NEW.bill_discount_amount
        OR items.taxes IS DISTINCT FROM NEW.tax_amount
        OR NEW.tax_added IS DISTINCT FROM (CASE WHEN policy.mode='EXCLUSIVE' THEN NEW.tax_amount ELSE 0 END)
        OR items.net + NEW.tax_added IS DISTINCT FROM NEW.total OR tendered IS DISTINCT FROM NEW.total THEN
        RAISE EXCEPTION 'Posted sale must reconcile with its lines, discounts, payments, and stock movements'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$$;

COMMIT;
