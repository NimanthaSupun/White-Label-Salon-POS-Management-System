BEGIN;
LOCK TABLE stock_movements, stock_balances IN SHARE ROW EXCLUSIVE MODE;
-- AlterTable
ALTER TABLE "goods_receipt_lines" ADD COLUMN     "expires_on" DATE,
ADD COLUMN     "lot_number" VARCHAR(80);

-- CreateTable
CREATE TABLE "product_lots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "product_id" UUID NOT NULL,
    "origin_id" UUID,
    "opening_location_id" UUID,
    "opening_quantity" DECIMAL(24,3) NOT NULL DEFAULT 0,
    "lot_number" VARCHAR(80),
    "expires_on" DATE,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lot_allocations" (
    "movement_id" UUID NOT NULL,
    "lot_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,

    CONSTRAINT "lot_allocations_pkey" PRIMARY KEY ("movement_id","lot_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_lots_origin_id_key" ON "product_lots"("origin_id");

-- CreateIndex
CREATE INDEX "product_lots_product_id_expires_on_created_at_idx" ON "product_lots"("product_id", "expires_on", "created_at");

-- CreateIndex
CREATE INDEX "lot_allocations_lot_id_idx" ON "lot_allocations"("lot_id");

-- AddForeignKey
ALTER TABLE "product_lots" ADD CONSTRAINT "product_lots_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "product_lots" ADD CONSTRAINT "product_lots_origin_id_fkey" FOREIGN KEY ("origin_id") REFERENCES "stock_movements"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "product_lots" ADD CONSTRAINT "product_lots_opening_location_id_fkey" FOREIGN KEY ("opening_location_id") REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "lot_allocations" ADD CONSTRAINT "lot_allocations_movement_id_fkey" FOREIGN KEY ("movement_id") REFERENCES "stock_movements"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "lot_allocations" ADD CONSTRAINT "lot_allocations_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "product_lots"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE goods_receipt_lines ADD CHECK (lot_number IS NULL OR length(trim(lot_number))>0);
ALTER TABLE product_lots ADD CHECK (
 (origin_id IS NULL AND opening_location_id IS NOT NULL AND opening_quantity>0 AND expires_on IS NULL AND lot_number IS NULL)
 OR (origin_id IS NOT NULL AND opening_location_id IS NULL AND opening_quantity=0));
ALTER TABLE lot_allocations ADD CHECK(quantity<>0);
CREATE TRIGGER immutable_lot BEFORE UPDATE OR DELETE ON product_lots FOR EACH ROW EXECUTE FUNCTION preserve_stock_record();
CREATE TRIGGER immutable_allocation BEFORE UPDATE OR DELETE ON lot_allocations FOR EACH ROW EXECUTE FUNCTION preserve_stock_record();

-- Only on-hand quantities at cutover can be established for older stock.
INSERT INTO product_lots(product_id,opening_location_id,opening_quantity)
 SELECT product_id,location_id,quantity FROM stock_balances WHERE quantity>0;

-- After cutover only movement triggers may extend either ledger.
CREATE FUNCTION require_lot_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF pg_trigger_depth()<2 THEN
   RAISE EXCEPTION 'Batch entries require a stock movement' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER require_lot_origin BEFORE INSERT ON product_lots FOR EACH ROW EXECUTE FUNCTION require_lot_movement();
CREATE TRIGGER require_allocation_origin BEFORE INSERT ON lot_allocations FOR EACH ROW EXECUTE FUNCTION require_lot_movement();

CREATE VIEW lot_balances AS
 SELECT l.product_id,b.location_id,l.id lot_id,l.lot_number,l.expires_on,l.created_at,l.origin_id,sum(b.quantity) quantity
 FROM product_lots l JOIN (
 SELECT id lot_id,opening_location_id location_id,opening_quantity quantity FROM product_lots WHERE opening_quantity>0
 UNION ALL
 SELECT a.lot_id,m.location_id,a.quantity FROM lot_allocations a JOIN stock_movements m ON m.id=a.movement_id
 ) b ON b.lot_id=l.id
 GROUP BY l.id,b.location_id HAVING sum(b.quantity)>0;

CREATE FUNCTION allocate_movement_lots() RETURNS trigger LANGUAGE plpgsql AS $$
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
    AND (NEW.kind='ADJUSTMENT' OR expires_on IS NULL OR expires_on>=business_day)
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
CREATE TRIGGER post_lot_allocations AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION allocate_movement_lots();
COMMIT;
