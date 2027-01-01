BEGIN;
-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "supplier_credit_id" UUID;

-- AlterTable
ALTER TABLE "supplier_settlements" ADD COLUMN     "return_line_id" UUID,
ADD COLUMN     "return_quantity" DECIMAL(14,3),
ADD COLUMN     "return_reason" VARCHAR(250);

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_supplier_credit_id_key" ON "stock_movements"("supplier_credit_id");

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_supplier_credit_id_fkey" FOREIGN KEY ("supplier_credit_id") REFERENCES "supplier_settlements"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "supplier_settlements" ADD CONSTRAINT "supplier_settlements_return_line_id_fkey" FOREIGN KEY ("return_line_id") REFERENCES "goods_receipt_lines"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


ALTER TABLE supplier_settlements ADD CHECK(
 (return_line_id IS NULL AND return_quantity IS NULL AND return_reason IS NULL)
 OR (kind='CREDIT' AND return_line_id IS NOT NULL AND return_quantity IS NOT NULL AND return_quantity>0
 AND return_reason IS NOT NULL AND length(trim(return_reason))>=3));
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_origin_shape,
 ADD CHECK ((kind='SUPPLIER_RETURN')=(supplier_credit_id IS NOT NULL)),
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
 OR (kind IN ('CONSUMPTION','WASTE','SUPPLIER_RETURN') AND goods_receipt_line_id IS NULL AND sale_line_id IS NULL
 AND quantity_delta<0 AND value_delta IS NULL));


CREATE FUNCTION post_supplier_return() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r goods_receipt_lines%ROWTYPE; prior numeric;
BEGIN
 SELECT l.* INTO STRICT r FROM goods_receipt_lines l JOIN supplier_invoices i ON i.receipt_id=l.receipt_id
 WHERE i.id=NEW.invoice_id AND l.id=NEW.return_line_id;
 PERFORM 1 FROM products WHERE id=r.product_id FOR UPDATE;
 SELECT coalesce(sum(return_quantity),0) INTO prior FROM supplier_settlements
 WHERE return_line_id=r.id AND id<>NEW.id;
 IF current_setting('salon.development_valuation',true) IS DISTINCT FROM 'on'
 OR NOT EXISTS(SELECT FROM users WHERE id=NEW.actor_id AND role='OWNER')
 OR prior+NEW.return_quantity>r.quantity
 OR NEW.amount<>round((prior+NEW.return_quantity)*r.unit_cost,2)-round(prior*r.unit_cost,2)
 THEN RAISE EXCEPTION 'Invalid supplier return' USING ERRCODE='23514'; END IF;
 INSERT INTO stock_movements(product_id,location_id,actor_user_id,occurred_at,kind,quantity_delta,supplier_credit_id)
 VALUES(r.product_id,r.location_id,NEW.actor_id,NEW.created_at,'SUPPLIER_RETURN',-NEW.return_quantity,NEW.id);
 RETURN NEW;
END $$;
CREATE TRIGGER supplier_return AFTER INSERT ON supplier_settlements FOR EACH ROW
 WHEN (NEW.return_line_id IS NOT NULL) EXECUTE FUNCTION post_supplier_return();

CREATE OR REPLACE FUNCTION allocate_movement_lots() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 business_day date:=(NEW.occurred_at AT TIME ZONE 'Asia/Colombo')::date;
 remaining numeric:=abs(NEW.quantity_delta);
 portion numeric; skipped numeric; sold_id uuid; origin uuid; batch record;
 label text; expiry date; factor numeric; outward boolean;
BEGIN
 -- The movement_cost trigger holds the product lock and has posted the pool balance.
 IF NEW.kind='SUPPLIER_RETURN' THEN
   SELECT b.lot_id INTO STRICT origin FROM supplier_settlements s
     JOIN stock_movements m ON m.goods_receipt_line_id=s.return_line_id
     JOIN lot_balances b ON b.origin_id=m.id AND b.location_id=m.location_id
     WHERE s.id=NEW.supplier_credit_id AND b.quantity>=remaining
       AND m.product_id=NEW.product_id AND m.location_id=NEW.location_id
       AND s.actor_id=NEW.actor_user_id AND s.return_quantity=remaining;
   INSERT INTO lot_allocations VALUES(NEW.id,origin,-remaining);
   remaining:=0;
 ELSIF NEW.quantity_delta<0 THEN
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
