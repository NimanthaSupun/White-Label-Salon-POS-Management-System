BEGIN;
CREATE OR REPLACE FUNCTION post_stock_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b stock_balances%ROWTYPE;
BEGIN
 PERFORM 1 FROM products WHERE id=NEW.product_id AND active FOR UPDATE;
 IF NOT FOUND OR current_setting('salon.development_valuation',true) IS DISTINCT FROM 'on'
 OR NOT EXISTS (SELECT FROM stock_locations l WHERE l.id=NEW.location_id AND l.archived_at IS NULL AND (
    (l.code='RETAIL' AND EXISTS(SELECT FROM products WHERE id=NEW.product_id AND unit=NEW.unit))
    OR (l.code='BACK_BAR' AND l.kind='INTERNAL' AND NEW.kind='COUNT' AND EXISTS(
       SELECT FROM stock_transfers WHERE product_id=NEW.product_id AND internal_unit=NEW.unit))))
 OR NOT EXISTS (SELECT FROM users WHERE id=NEW.actor_id AND role='OWNER') THEN
    RAISE EXCEPTION 'Invalid stock change' USING ERRCODE='23514';
 END IF;
 INSERT INTO stock_balances VALUES (NEW.product_id,NEW.location_id,0,0,0) ON CONFLICT DO NOTHING;
 SELECT * INTO STRICT b FROM stock_balances WHERE product_id=NEW.product_id AND location_id=NEW.location_id FOR UPDATE;
 IF b.quantity<>NEW.expected OR b.revision<>NEW.revision OR (NEW.kind='OPENING' AND b.value IS NOT NULL) THEN
   RAISE EXCEPTION 'Stock changed' USING ERRCODE='23514';
 END IF;
 IF NEW.expected=NEW.counted THEN
   UPDATE stock_balances SET revision=revision+1,value=coalesce(NEW.opening_value,value)
   WHERE product_id=NEW.product_id AND location_id=NEW.location_id;
 ELSE
   INSERT INTO stock_movements(product_id,location_id,actor_user_id,occurred_at,kind,quantity_delta,change_id)
    VALUES (NEW.product_id,NEW.location_id,NEW.actor_id,NEW.created_at,'ADJUSTMENT',NEW.counted-NEW.expected,NEW.id);
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION validate_pool() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind IN ('CONSUMPTION','WASTE') THEN
   IF current_setting('salon.development_valuation',true) IS DISTINCT FROM 'on'
      OR NOT EXISTS(SELECT FROM stock_locations WHERE id=NEW.location_id AND code='BACK_BAR' AND archived_at IS NULL)
   THEN RAISE EXCEPTION 'Invalid internal movement' USING ERRCODE='23514'; END IF;
   IF NEW.kind='CONSUMPTION' AND NOT EXISTS(
     SELECT FROM ingredient_versions v JOIN sale_lines l ON l.service_id=v.service_id
     JOIN sales s ON s.id=l.sale_id WHERE v.id=NEW.ingredient_id AND v.product_id=NEW.product_id
     AND l.id=NEW.consumed_line_id AND s.status='POSTED' AND s.posted_at=NEW.occurred_at
     AND v.quantity*l.quantity=NEW.standard_quantity AND s.posted_by_user_id=NEW.actor_user_id
     AND v.effective_on<=(NEW.occurred_at AT TIME ZONE 'Asia/Colombo')::date)
   THEN RAISE EXCEPTION 'Invalid recipe origin' USING ERRCODE='23514'; END IF;
 ELSIF NEW.kind='ADJUSTMENT' AND EXISTS (
   SELECT FROM stock_changes c JOIN stock_locations l ON l.id=c.location_id
   WHERE c.id=NEW.change_id AND c.kind='COUNT' AND l.code='BACK_BAR' AND l.id=NEW.location_id
 ) THEN
   RETURN NEW;
 ELSIF NEW.kind='TRANSFER' THEN
   IF NOT EXISTS(SELECT FROM stock_locations WHERE id=NEW.location_id AND code IN ('RETAIL','BACK_BAR'))
   THEN RAISE EXCEPTION 'Invalid transfer location' USING ERRCODE='23514'; END IF;
 ELSIF EXISTS(SELECT FROM stock_locations WHERE id=NEW.location_id AND kind='INTERNAL') THEN
   RAISE EXCEPTION 'Invalid back-bar movement' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

COMMIT;
