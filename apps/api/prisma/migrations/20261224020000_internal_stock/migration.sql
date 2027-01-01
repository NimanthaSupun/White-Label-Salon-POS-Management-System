BEGIN;
-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "transfer_id" UUID;

-- CreateTable
CREATE TABLE "stock_transfers" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "direction" TEXT NOT NULL,
    "retail_unit" TEXT NOT NULL,
    "internal_unit" TEXT NOT NULL,
    "factor" DECIMAL(12,3) NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "reason" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_transfers_product_id_created_at_idx" ON "stock_transfers"("product_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_transfer_id_location_id_key" ON "stock_movements"("transfer_id", "location_id");

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "stock_transfers"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE stock_locations DROP CONSTRAINT stock_locations_kind_check,
 ADD CONSTRAINT stock_locations_kind_check CHECK(kind='RETAIL' OR (kind='INTERNAL' AND code='BACK_BAR'));
INSERT INTO stock_locations(code,name,kind) VALUES ('BACK_BAR','Back-bar stock','INTERNAL');

ALTER TABLE stock_transfers ADD CHECK(direction IN ('TO_INTERNAL','TO_RETAIL')
 AND quantity>0 AND factor>0 AND quantity*factor=round(quantity*factor,3)
 AND quantity*factor<=99999999999.999 AND length(trim(reason)) BETWEEN 3 AND 250
 AND ((internal_unit=retail_unit AND factor=1) OR
 (lower(retail_unit) IN ('bottle','tube','jar','pack','box','container') AND internal_unit IN ('ml','g') )
 OR (lower(retail_unit) IN ('l','litre','liter') AND internal_unit='ml' AND factor=1000)
 OR (lower(retail_unit)='kg' AND internal_unit='g' AND factor=1000)));
CREATE TRIGGER immutable_transfer BEFORE UPDATE OR DELETE ON stock_transfers
 FOR EACH ROW EXECUTE FUNCTION preserve_stock_record();
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_origin_shape,
 ADD CHECK((kind='TRANSFER')=(transfer_id IS NOT NULL)),
ADD CONSTRAINT stock_movements_origin_shape CHECK (
 (kind='RECEIPT' AND goods_receipt_line_id IS NOT NULL AND sale_line_id IS NULL
 AND quantity_delta BETWEEN 0.001 AND 99999999999.999 AND value_delta IS NOT NULL AND value_delta BETWEEN 0 AND 99999999999999.999999)
 OR (kind='SALE' AND goods_receipt_line_id IS NULL AND sale_line_id IS NOT NULL
 AND quantity_delta BETWEEN -999.999 AND -0.001 AND value_delta IS NULL)
 OR (kind='RETURN' AND goods_receipt_line_id IS NULL AND sale_line_id IS NULL
 AND quantity_delta BETWEEN 0.001 AND 999.999 AND value_delta IS NULL)
 OR (kind='ADJUSTMENT' AND goods_receipt_line_id IS NULL AND sale_line_id IS NULL
 AND quantity_delta<>0 AND value_delta IS NULL)
 OR (kind='TRANSFER' AND goods_receipt_line_id IS NULL AND sale_line_id IS NULL
 AND quantity_delta<>0 AND value_delta IS NULL));

CREATE OR REPLACE FUNCTION record_movement_cost() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 b stock_balances%ROWTYPE;
 change stock_changes%ROWTYPE;
 cost numeric;
 source_cost numeric;
 sold numeric;
 prior numeric;
 original_line uuid;
 method_name text:='MOVING_AVERAGE_V1';
 enabled boolean:=coalesce(current_setting('salon.development_valuation',true),'')='on';
BEGIN
 PERFORM 1 FROM products WHERE id=NEW.product_id FOR UPDATE;
 INSERT INTO stock_balances VALUES (NEW.product_id,NEW.location_id,0,0,0) ON CONFLICT DO NOTHING;
 SELECT * INTO STRICT b FROM stock_balances WHERE product_id=NEW.product_id AND location_id=NEW.location_id FOR UPDATE;
 IF b.quantity+NEW.quantity_delta<0 THEN
   RAISE EXCEPTION 'Insufficient stock' USING ERRCODE='23514';
 END IF;
 IF NEW.kind='ADJUSTMENT' THEN
   SELECT * INTO STRICT change FROM stock_changes WHERE id=NEW.change_id;
   IF NOT enabled OR change.product_id<>NEW.product_id OR change.location_id<>NEW.location_id
     OR change.actor_id<>NEW.actor_user_id OR change.created_at<>NEW.occurred_at
     OR change.counted-change.expected<>NEW.quantity_delta OR change.revision<>b.revision THEN
     RAISE EXCEPTION 'Invalid stock adjustment' USING ERRCODE='23514';
   END IF;
 END IF;
 IF NEW.kind='RECEIPT' THEN
   cost:=NEW.value_delta;
   method_name:='ACQUISITION';
 ELSIF NEW.kind='TRANSFER' THEN
   IF NOT enabled OR b.value IS NULL THEN
     RAISE EXCEPTION 'Transfer requires valued stock' USING ERRCODE='23514';
   END IF;
   -- The second leg receives exactly the value removed by the first.
   IF NEW.quantity_delta<0 THEN
     cost:=-stock_cost_portion(b.value,-NEW.quantity_delta,b.quantity);
   ELSE
     SELECT -c.delta INTO STRICT cost FROM stock_movements m
       JOIN movement_costs c ON c.movement_id=m.id
       WHERE m.transfer_id=NEW.transfer_id AND m.quantity_delta<0;
   END IF;
   method_name:='TRANSFER_V1';
 ELSIF NOT enabled THEN
   method_name:='UNVALUED';
 ELSIF NEW.kind='RETURN' THEN
   -- Only sellable quantities consume the original cost snapshot.
   SELECT l.id,l.quantity,-c.delta INTO STRICT original_line,sold,source_cost
    FROM reversal_lines r JOIN sale_lines l ON l.id=r.line_id
    JOIN stock_movements m ON m.sale_line_id=l.id
    JOIN movement_costs c ON c.movement_id=m.id WHERE r.id=NEW.return_id;
   SELECT coalesce(sum(m.quantity_delta),0) INTO prior FROM reversal_lines r
    JOIN stock_movements m ON m.return_id=r.id WHERE r.line_id=original_line AND m.id<>NEW.id;
   cost:=stock_cost_portion(source_cost,prior+NEW.quantity_delta,sold)-stock_cost_portion(source_cost,prior,sold);
   method_name:='ORIGINAL_SALE';
 ELSIF NEW.quantity_delta>0 THEN
   cost:=NEW.quantity_delta*change.unit_cost;
   method_name:='DOCUMENTED_GAIN';
 ELSIF NEW.quantity_delta=-b.quantity THEN
   cost:=-b.value;
 ELSE
   cost:=-stock_cost_portion(b.value,-NEW.quantity_delta,b.quantity);
 END IF;
 UPDATE stock_balances SET quantity=b.quantity+NEW.quantity_delta,revision=b.revision+1,
    value=CASE WHEN b.quantity+NEW.quantity_delta=0 THEN 0 ELSE b.value+cost END
    WHERE product_id=b.product_id AND location_id=b.location_id RETURNING * INTO b;
 INSERT INTO movement_costs(movement_id,method,delta,balance_after,quantity_after)
 VALUES (NEW.id,method_name,cost,b.value,b.quantity);
 RETURN NEW;
END $$;
CREATE FUNCTION post_stock_transfer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE retail uuid; internal_site uuid; outward boolean:=NEW.direction='TO_INTERNAL';
BEGIN
 PERFORM 1 FROM products WHERE id=NEW.product_id AND active AND unit=NEW.retail_unit FOR UPDATE;
 IF NOT FOUND OR EXISTS (SELECT FROM stock_transfers WHERE product_id=NEW.product_id AND id<>NEW.id
   AND (internal_unit<>NEW.internal_unit OR factor<>NEW.factor OR retail_unit<>NEW.retail_unit)) THEN
   RAISE EXCEPTION 'Conversion mismatch' USING ERRCODE='23514';
 END IF;
 SELECT id INTO STRICT retail FROM stock_locations WHERE code='RETAIL' AND kind='RETAIL' AND archived_at IS NULL FOR SHARE;
 SELECT id INTO STRICT internal_site FROM stock_locations WHERE code='BACK_BAR' AND kind='INTERNAL' AND archived_at IS NULL FOR SHARE;
 INSERT INTO stock_movements(product_id,location_id,kind,quantity_delta,transfer_id,actor_user_id,occurred_at)
 VALUES(NEW.product_id,CASE WHEN outward THEN retail ELSE internal_site END,'TRANSFER',
   -NEW.quantity*CASE WHEN outward THEN 1 ELSE NEW.factor END,NEW.id,NEW.actor_id,NEW.created_at);
 INSERT INTO stock_movements(product_id,location_id,kind,quantity_delta,transfer_id,actor_user_id,occurred_at)
 VALUES(NEW.product_id,CASE WHEN outward THEN internal_site ELSE retail END,'TRANSFER',
   NEW.quantity*CASE WHEN outward THEN NEW.factor ELSE 1 END,NEW.id,NEW.actor_id,NEW.created_at);
 RETURN NEW;
END $$;
CREATE TRIGGER post_transfer AFTER INSERT ON stock_transfers FOR EACH ROW EXECUTE FUNCTION post_stock_transfer();

CREATE FUNCTION validate_pool() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind='TRANSFER' THEN
   IF NOT EXISTS(SELECT FROM stock_locations WHERE id=NEW.location_id AND code IN ('RETAIL','BACK_BAR'))
   THEN RAISE EXCEPTION 'Invalid transfer location' USING ERRCODE='23514'; END IF;
 ELSIF EXISTS(SELECT FROM stock_locations WHERE id=NEW.location_id AND kind='INTERNAL') THEN
   RAISE EXCEPTION 'Only transfers permitted at back bar' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_stock_pool BEFORE INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION validate_pool();
COMMIT;
