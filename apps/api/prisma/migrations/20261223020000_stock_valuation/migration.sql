BEGIN;
-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "change_id" UUID;

-- CreateTable
CREATE TABLE "stock_balances" (
    "product_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "quantity" DECIMAL(24,3) NOT NULL,
    "value" DECIMAL(34,6),
    "revision" BIGINT NOT NULL,

    CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("product_id","location_id")
);

-- CreateTable
CREATE TABLE "movement_costs" (
    "movement_id" UUID NOT NULL,
    "method" TEXT NOT NULL,
    "delta" DECIMAL(34,6),
    "balance_after" DECIMAL(34,6),
    "quantity_after" DECIMAL(24,3),

    CONSTRAINT "movement_costs_pkey" PRIMARY KEY ("movement_id")
);

-- CreateTable
CREATE TABLE "stock_changes" (
    "id" UUID NOT NULL,
    "digest" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "product_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "revision" BIGINT NOT NULL,
    "expected" DECIMAL(24,3) NOT NULL,
    "counted" DECIMAL(24,3) NOT NULL,
    "unit" TEXT NOT NULL,
    "unit_cost" DECIMAL(14,2),
    "opening_value" DECIMAL(34,6),
    "evidence" TEXT,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stock_changes_product_id_location_id_revision_key" ON "stock_changes"("product_id", "location_id", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_change_id_key" ON "stock_movements"("change_id");

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_change_id_fkey" FOREIGN KEY ("change_id") REFERENCES "stock_changes"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "movement_costs" ADD CONSTRAINT "movement_costs_movement_id_fkey" FOREIGN KEY ("movement_id") REFERENCES "stock_movements"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_changes" ADD CONSTRAINT "stock_changes_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_changes" ADD CONSTRAINT "stock_changes_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_changes" ADD CONSTRAINT "stock_changes_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Preserve known receipt costs. Do not infer the cost of historical outflows.
INSERT INTO movement_costs(movement_id,method,delta)
SELECT id,'LEGACY',value_delta FROM stock_movements;
INSERT INTO stock_balances(product_id,location_id,quantity,value,revision)
SELECT product_id,location_id,sum(quantity_delta),
 CASE WHEN sum(quantity_delta)=0 THEN 0
      WHEN count(value_delta)=count(*) THEN sum(value_delta) END,count(*)
FROM stock_movements GROUP BY product_id,location_id;

ALTER TABLE stock_balances ADD CHECK(quantity>=0 AND revision>=0 AND value>=0
 AND (quantity>0 OR value IS NOT DISTINCT FROM 0));
ALTER TABLE stock_changes ADD CHECK(
 length(trim(reason)) BETWEEN 3 AND 250 AND expected>=0 AND counted>=0
 AND abs(counted-expected)<=99999999999.999
 AND (unit_cost IS NOT NULL)=(counted>expected) AND unit_cost>=0
 AND (kind='OPENING')=(opening_value IS NOT NULL) AND opening_value>=0
 AND (kind='OPENING')=(evidence IS NOT NULL) AND length(trim(evidence)) BETWEEN 3 AND 250
 AND (kind='COUNT' OR (kind='OPENING' AND counted=expected AND expected>0)
 OR (kind='GAIN' AND counted>expected) OR (kind IN ('LOSS','DAMAGE') AND counted<expected)));
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_origin_shape,
 ADD CHECK((kind='ADJUSTMENT')=(change_id IS NOT NULL)),
 ADD CONSTRAINT stock_movements_origin_shape CHECK (
 (kind='RECEIPT' AND goods_receipt_line_id IS NOT NULL AND sale_line_id IS NULL
 AND quantity_delta BETWEEN 0.001 AND 99999999999.999 AND value_delta IS NOT NULL AND value_delta BETWEEN 0 AND 99999999999999.999999)
 OR (kind='SALE' AND goods_receipt_line_id IS NULL AND sale_line_id IS NOT NULL
 AND quantity_delta BETWEEN -999.999 AND -0.001 AND value_delta IS NULL)
 OR (kind='RETURN' AND goods_receipt_line_id IS NULL AND sale_line_id IS NULL
 AND quantity_delta BETWEEN 0.001 AND 999.999 AND value_delta IS NULL)
 OR (kind='ADJUSTMENT' AND goods_receipt_line_id IS NULL AND sale_line_id IS NULL
 AND quantity_delta<>0 AND value_delta IS NULL));

CREATE FUNCTION preserve_stock_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Stock records are immutable' USING ERRCODE='23514';
END $$;
CREATE TRIGGER immutable_stock_change BEFORE UPDATE OR DELETE ON stock_changes
 FOR EACH ROW EXECUTE FUNCTION preserve_stock_record();
CREATE TRIGGER immutable_movement_cost BEFORE UPDATE OR DELETE ON movement_costs
 FOR EACH ROW EXECUTE FUNCTION preserve_stock_record();

-- Exact half-up allocation of a nonnegative value in millionths.
CREATE FUNCTION stock_cost_portion(amount numeric, part numeric, whole numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE STRICT AS $$
 SELECT div(amount*2000000*part+whole,2*whole)*0.000001
$$;

-- One writer for quantity and carrying value across all document types.
CREATE FUNCTION record_movement_cost() RETURNS trigger LANGUAGE plpgsql AS $$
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
CREATE TRIGGER movement_cost AFTER INSERT ON stock_movements
 FOR EACH ROW EXECUTE FUNCTION record_movement_cost();

CREATE FUNCTION post_stock_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b stock_balances%ROWTYPE;
BEGIN
 PERFORM 1 FROM products WHERE id=NEW.product_id AND active AND unit=NEW.unit FOR UPDATE;
 IF NOT FOUND OR current_setting('salon.development_valuation',true) IS DISTINCT FROM 'on'
 OR NOT EXISTS (SELECT FROM stock_locations WHERE id=NEW.location_id AND code='RETAIL' AND archived_at IS NULL)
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
CREATE TRIGGER apply_stock_change AFTER INSERT ON stock_changes FOR EACH ROW EXECUTE FUNCTION post_stock_change();
COMMIT;
