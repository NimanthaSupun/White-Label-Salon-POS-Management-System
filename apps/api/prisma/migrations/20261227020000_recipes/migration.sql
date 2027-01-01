BEGIN;
-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "consumed_line_id" UUID,
ADD COLUMN     "ingredient_id" UUID,
ADD COLUMN     "standard_quantity" DECIMAL(14,3),
ADD COLUMN     "usage_reason" VARCHAR(250);

-- CreateTable
CREATE TABLE "ingredient_versions" (
    "id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "effective_on" DATE NOT NULL,
    "quantity" DECIMAL(11,3) NOT NULL,
    "unit" TEXT NOT NULL,
    "reason" VARCHAR(250) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sequence" SERIAL NOT NULL,

    CONSTRAINT "ingredient_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ingredient_versions_sequence_key" ON "ingredient_versions"("sequence");

-- CreateIndex
CREATE INDEX "ingredient_versions_service_id_product_id_effective_on_sequ_idx" ON "ingredient_versions"("service_id", "product_id", "effective_on", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_consumed_line_id_product_id_key" ON "stock_movements"("consumed_line_id", "product_id");

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_ingredient_id_fkey" FOREIGN KEY ("ingredient_id") REFERENCES "ingredient_versions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_consumed_line_id_fkey" FOREIGN KEY ("consumed_line_id") REFERENCES "sale_lines"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ingredient_versions" ADD CONSTRAINT "ingredient_versions_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ingredient_versions" ADD CONSTRAINT "ingredient_versions_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ingredient_versions" ADD CONSTRAINT "ingredient_versions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE ingredient_versions ADD CHECK(quantity>=0 AND length(trim(reason))>=3);
CREATE TRIGGER immutable_ingredient BEFORE UPDATE OR DELETE ON ingredient_versions
 FOR EACH ROW EXECUTE FUNCTION preserve_stock_record();

ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_origin_shape,
 ADD CHECK ((kind='CONSUMPTION')=(ingredient_id IS NOT NULL)
   AND (kind='CONSUMPTION')=(consumed_line_id IS NOT NULL)
   AND (kind='CONSUMPTION')=(standard_quantity IS NOT NULL)
   AND (usage_reason IS NULL OR (kind IN ('CONSUMPTION','WASTE') AND length(trim(usage_reason))>=3))
   AND (kind<>'WASTE' OR usage_reason IS NOT NULL)
   AND (kind<>'CONSUMPTION' OR (standard_quantity>0 AND (standard_quantity=-quantity_delta OR usage_reason IS NOT NULL)))),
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
 AND quantity_delta<>0 AND value_delta IS NULL)
 OR (kind IN ('CONSUMPTION','WASTE') AND goods_receipt_line_id IS NULL AND sale_line_id IS NULL
 AND quantity_delta<0 AND value_delta IS NULL));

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
 ELSIF NEW.kind='TRANSFER' THEN
   IF NOT EXISTS(SELECT FROM stock_locations WHERE id=NEW.location_id AND code IN ('RETAIL','BACK_BAR'))
   THEN RAISE EXCEPTION 'Invalid transfer location' USING ERRCODE='23514'; END IF;
 ELSIF EXISTS(SELECT FROM stock_locations WHERE id=NEW.location_id AND kind='INTERNAL') THEN
   RAISE EXCEPTION 'Invalid back-bar movement' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

-- Waste removes expired quantities first. Service consumption still excludes them.
CREATE OR REPLACE FUNCTION allocate_movement_lots() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 business_day date:=(NEW.occurred_at AT TIME ZONE 'Asia/Colombo')::date;
 remaining numeric:=abs(NEW.quantity_delta);
 portion numeric; skipped numeric; sold_id uuid; origin uuid; batch record;
 label text; expiry date; factor numeric; outward boolean;
BEGIN
 -- The movement_cost trigger holds the product lock and has posted the pool balance.
 IF NEW.quantity_delta<0 THEN
   FOR batch IN SELECT * FROM lot_balances
    WHERE product_id=NEW.product_id AND location_id=NEW.location_id
    AND (NEW.kind IN ('ADJUSTMENT','WASTE') OR expires_on IS NULL OR expires_on>=business_day)
    ORDER BY expires_on NULLS LAST,created_at,lot_id
   LOOP
     portion:=least(remaining,batch.quantity);
     INSERT INTO lot_allocations VALUES(NEW.id,batch.lot_id,-portion);
     remaining:=remaining-portion;
     EXIT WHEN remaining=0;
   END LOOP;
 ELSIF NEW.kind='TRANSFER' THEN
   SELECT t.factor,t.direction='TO_INTERNAL' INTO STRICT factor,outward FROM stock_transfers t WHERE t.id=NEW.transfer_id;
   FOR batch IN SELECT a.lot_id,-a.quantity quantity FROM lot_allocations a JOIN stock_movements m ON m.id=a.movement_id
    WHERE m.transfer_id=NEW.transfer_id AND m.quantity_delta<0
   LOOP
     portion:=CASE WHEN outward THEN batch.quantity*factor ELSE batch.quantity/factor END;
     IF portion<>round(portion,3) OR (NOT outward AND portion*factor<>batch.quantity) THEN
       RAISE EXCEPTION 'Inexact batch conversion' USING ERRCODE='23514';
     END IF;
     INSERT INTO lot_allocations VALUES(NEW.id,batch.lot_id,portion);
     remaining:=remaining-portion;
   END LOOP;
 ELSIF NEW.kind='RETURN' THEN
   -- Follow original FEFO order, skipping previous returns including non-restocked units.
   SELECT m.id,coalesce((SELECT sum(prev.quantity) FROM reversal_lines prev
     JOIN sale_reversals prev_doc ON prev_doc.id=prev.reversal_id
     WHERE prev.line_id=r.line_id AND prev_doc.number<doc.number),0)
   INTO STRICT sold_id,skipped FROM reversal_lines r JOIN sale_reversals doc ON doc.id=r.reversal_id
   JOIN stock_movements m ON m.sale_line_id=r.line_id WHERE r.id=NEW.return_id;
   IF EXISTS(SELECT FROM lot_allocations WHERE movement_id=sold_id) THEN
     FOR batch IN SELECT l.id,-a.quantity quantity FROM lot_allocations a JOIN product_lots l ON l.id=a.lot_id
       WHERE a.movement_id=sold_id ORDER BY l.expires_on NULLS LAST,l.created_at,l.id
     LOOP
       IF skipped>=batch.quantity THEN skipped:=skipped-batch.quantity; CONTINUE; END IF;
       portion:=least(remaining,batch.quantity-skipped);
       skipped:=0;
       INSERT INTO lot_allocations VALUES(NEW.id,batch.id,portion);
       remaining:=remaining-portion;
       EXIT WHEN remaining=0;
     END LOOP;
   ELSE
     -- A pre-migration sale has no recorded batch.
     INSERT INTO product_lots(product_id,origin_id,created_at) VALUES(NEW.product_id,NEW.id,NEW.occurred_at) RETURNING id INTO origin;
     INSERT INTO lot_allocations VALUES(NEW.id,origin,remaining);
     remaining:=0;
   END IF;
 ELSE
   IF NEW.kind='RECEIPT' THEN
     SELECT lot_number,expires_on INTO STRICT label,expiry FROM goods_receipt_lines WHERE id=NEW.goods_receipt_line_id;
     IF expiry<business_day THEN RAISE EXCEPTION 'Expired intake' USING ERRCODE='23514'; END IF;
   END IF;
   INSERT INTO product_lots(product_id,origin_id,lot_number,expires_on,created_at)
    VALUES(NEW.product_id,NEW.id,label,expiry,NEW.occurred_at) RETURNING id INTO origin;
   INSERT INTO lot_allocations VALUES(NEW.id,origin,remaining);
   remaining:=0;
 END IF;
 IF remaining<>0 THEN RAISE EXCEPTION 'Insufficient eligible batch quantity' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
COMMIT;
