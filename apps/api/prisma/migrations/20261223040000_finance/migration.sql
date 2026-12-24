BEGIN;
-- CreateTable
CREATE TABLE "finance_requests" (
    "id" UUID NOT NULL,
    "digest" TEXT NOT NULL,
    "actor_id" UUID NOT NULL,
    "result_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_categories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "category_name" TEXT,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" "payment_method" NOT NULL,
    "source" TEXT,
    "paid_on" DATE NOT NULL,
    "creator_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "posted_at" TIMESTAMPTZ(3),
    "poster_id" UUID,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_attachments" (
    "expense_id" UUID NOT NULL,
    "image" BYTEA NOT NULL,

    CONSTRAINT "expense_attachments_pkey" PRIMARY KEY ("expense_id")
);

-- CreateTable
CREATE TABLE "expense_reversals" (
    "id" UUID NOT NULL,
    "expense_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "source" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "expense_reversals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_sessions" (
    "id" UUID NOT NULL,
    "opening" DECIMAL(14,2) NOT NULL,
    "opened_at" TIMESTAMPTZ(3) NOT NULL,
    "opener_id" UUID NOT NULL,
    "closed_at" TIMESTAMPTZ(3),
    "closer_id" UUID,
    "expected" DECIMAL(22,2),
    "counted" DECIMAL(22,2),
    "variance" DECIMAL(22,2),
    "notes" TEXT,

    CONSTRAINT "cash_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_movements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "session_id" UUID,
    "kind" TEXT NOT NULL,
    "source_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT,
    "actor_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "business_date" DATE NOT NULL,

    CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "expenses_paid_on_id_idx" ON "expenses"("paid_on", "id");

-- CreateIndex
CREATE INDEX "expenses_category_id_paid_on_idx" ON "expenses"("category_id", "paid_on");

-- CreateIndex
CREATE UNIQUE INDEX "expense_reversals_expense_id_key" ON "expense_reversals"("expense_id");

-- CreateIndex
CREATE INDEX "expense_reversals_created_at_idx" ON "expense_reversals"("created_at");

-- CreateIndex
CREATE INDEX "cash_sessions_opened_at_idx" ON "cash_sessions"("opened_at");

-- CreateIndex
CREATE INDEX "cash_movements_session_id_occurred_at_idx" ON "cash_movements"("session_id", "occurred_at");

-- CreateIndex
CREATE INDEX "cash_movements_business_date_idx" ON "cash_movements"("business_date");

-- CreateIndex
CREATE UNIQUE INDEX "cash_movements_kind_source_id_key" ON "cash_movements"("kind", "source_id");

-- AddForeignKey
ALTER TABLE "finance_requests" ADD CONSTRAINT "finance_requests_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "expense_categories"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_poster_id_fkey" FOREIGN KEY ("poster_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expense_attachments" ADD CONSTRAINT "expense_attachments_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expense_reversals" ADD CONSTRAINT "expense_reversals_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expense_reversals" ADD CONSTRAINT "expense_reversals_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_opener_id_fkey" FOREIGN KEY ("opener_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_closer_id_fkey" FOREIGN KEY ("closer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "cash_sessions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX expense_category_name ON expense_categories(lower(name));
CREATE UNIQUE INDEX single_open_drawer ON cash_sessions((true)) WHERE closed_at IS NULL;
ALTER TABLE expense_categories ADD CHECK(length(trim(name)) BETWEEN 2 AND 80);
ALTER TABLE expenses ADD CHECK(amount>0 AND length(trim(description)) BETWEEN 3 AND 250
 AND (reference IS NULL OR length(trim(reference)) BETWEEN 1 AND 80)
 AND num_nonnulls(poster_id,posted_at,category_name)=CASE WHEN posted_at IS NULL THEN 0 ELSE 3 END
 AND (source IS NOT NULL)=(method='CASH' AND posted_at IS NOT NULL)
 AND (source IS NULL OR source IN ('DRAWER','OUTSIDE','UNASSIGNED')));
ALTER TABLE expense_reversals ADD CHECK(length(trim(reason)) BETWEEN 3 AND 250
 AND (source IS NULL OR source IN ('DRAWER','OUTSIDE','UNASSIGNED')));
ALTER TABLE cash_sessions ADD CHECK(opening>=0 AND counted>=0
 AND num_nonnulls(closer_id,closed_at,counted,expected,variance)=CASE WHEN closed_at IS NULL THEN 0 ELSE 5 END
 AND variance=counted-expected AND closed_at>=opened_at);
ALTER TABLE cash_movements ADD CHECK(
 (kind IN ('SALE','EXPENSE_REVERSAL','ADDITION','ADJUST_UP') AND amount>0
 OR kind IN ('REFUND','VOID','EXPENSE','DEPOSIT','WITHDRAWAL','ADJUST_DOWN') AND amount<0)
 AND (kind IN ('SALE','EXPENSE_REVERSAL','REFUND','VOID','EXPENSE')
 OR (session_id IS NOT NULL AND reason IS NOT NULL AND length(trim(reason)) BETWEEN 3 AND 250)));

-- Historical collections and corrections have no physical drawer evidence.
INSERT INTO cash_movements(kind,source_id,amount,actor_id,occurred_at,business_date)
 SELECT 'SALE',s.id,p.amount,s.posted_by_user_id,s.posted_at,(s.posted_at AT TIME ZONE 'Asia/Colombo')::date
 FROM payments p JOIN sales s ON s.id=p.sale_id WHERE p.method='CASH'
 UNION ALL
 SELECT r.kind,r.id,-rp.amount,r.actor_id,r.created_at,(r.created_at AT TIME ZONE 'Asia/Colombo')::date
 FROM reversal_payments rp JOIN payments p ON p.id=rp.payment_id
 JOIN sale_reversals r ON r.id=rp.reversal_id WHERE p.method='CASH';

CREATE FUNCTION immutable_finance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'Posted financial records are immutable' USING ERRCODE='23514';
END $$;
CREATE TRIGGER protect_expense BEFORE UPDATE OR DELETE ON expenses
 FOR EACH ROW WHEN (OLD.posted_at IS NOT NULL) EXECUTE FUNCTION immutable_finance();
CREATE TRIGGER protect_reversal BEFORE UPDATE OR DELETE ON expense_reversals
 FOR EACH ROW EXECUTE FUNCTION immutable_finance();
CREATE TRIGGER protect_movement BEFORE UPDATE OR DELETE ON cash_movements
 FOR EACH ROW EXECUTE FUNCTION immutable_finance();
CREATE TRIGGER protect_request BEFORE UPDATE OR DELETE ON finance_requests
 FOR EACH ROW EXECUTE FUNCTION immutable_finance();
CREATE TRIGGER protect_session BEFORE UPDATE OR DELETE ON cash_sessions
 FOR EACH ROW WHEN (OLD.closed_at IS NOT NULL) EXECUTE FUNCTION immutable_finance();

CREATE FUNCTION check_receipt_attachment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent uuid;
BEGIN
 IF TG_OP='DELETE' THEN parent:=OLD.expense_id; ELSE parent:=NEW.expense_id; END IF;
 IF TG_OP='UPDATE' AND NEW.expense_id<>OLD.expense_id THEN RAISE EXCEPTION 'Cannot move receipt'; END IF;
 PERFORM 1 FROM expenses WHERE id=parent AND posted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Draft required' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER draft_attachment BEFORE INSERT OR UPDATE OR DELETE ON expense_attachments
 FOR EACH ROW EXECUTE FUNCTION check_receipt_attachment();

CREATE FUNCTION validate_drawer_close() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.closed_at IS NULL OR NEW.opening<>OLD.opening OR NEW.opened_at<>OLD.opened_at
 OR NEW.opener_id<>OLD.opener_id OR NEW.id<>OLD.id
 OR NEW.expected IS DISTINCT FROM OLD.opening+(SELECT coalesce(sum(amount),0) FROM cash_movements WHERE session_id=OLD.id)
 THEN RAISE EXCEPTION 'Invalid drawer closing' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_drawer_close BEFORE UPDATE ON cash_sessions
 FOR EACH ROW EXECUTE FUNCTION validate_drawer_close();
CREATE FUNCTION check_cash_session() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.session_id IS NOT NULL THEN
   PERFORM 1 FROM cash_sessions WHERE id=NEW.session_id AND closed_at IS NULL FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Drawer is closed' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER require_open_session BEFORE INSERT ON cash_movements
 FOR EACH ROW EXECUTE FUNCTION check_cash_session();

-- A single transaction lock serializes drawer assignment with opening and closing.
CREATE FUNCTION assign_cash_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 drawer uuid; origin uuid; actor uuid; event_kind text; delta numeric; event_time timestamptz;
 business_day date; source_type text; expense_row expenses%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='payments' THEN
   IF NEW.method<>'CASH' THEN RETURN NEW; END IF;
   SELECT id,posted_by_user_id,posted_at INTO STRICT origin,actor,event_time FROM sales WHERE id=NEW.sale_id;
   event_kind:='SALE'; delta:=NEW.amount;
 ELSIF TG_TABLE_NAME='reversal_payments' THEN
   IF NOT EXISTS(SELECT FROM payments WHERE id=NEW.payment_id AND method='CASH') THEN RETURN NEW; END IF;
   SELECT id,actor_id,created_at,kind INTO STRICT origin,actor,event_time,event_kind FROM sale_reversals WHERE id=NEW.reversal_id;
   delta:=-NEW.amount;
 ELSIF TG_TABLE_NAME='expenses' THEN
   IF NEW.posted_at IS NULL OR NEW.method<>'CASH' THEN RETURN NEW; END IF;
   origin:=NEW.id; actor:=NEW.poster_id; event_time:=NEW.posted_at; delta:=-NEW.amount;
   event_kind:='EXPENSE'; business_day:=NEW.paid_on; source_type:=NEW.source;
 ELSE
   SELECT * INTO STRICT expense_row FROM expenses WHERE id=NEW.expense_id AND posted_at IS NOT NULL;
   IF (NEW.source IS NOT NULL)<>(expense_row.method='CASH') THEN RAISE EXCEPTION 'Check cash source'; END IF;
   IF expense_row.method<>'CASH' THEN RETURN NEW; END IF;
   origin:=NEW.id; actor:=NEW.actor_id; event_time:=NEW.created_at; delta:=expense_row.amount;
   event_kind:='EXPENSE_REVERSAL'; source_type:=NEW.source;
 END IF;
 IF source_type='OUTSIDE' THEN RETURN NEW; END IF;
 business_day:=coalesce(business_day,(event_time AT TIME ZONE 'Asia/Colombo')::date);
 LOCK TABLE cash_sessions IN SHARE ROW EXCLUSIVE MODE;
 IF source_type IS DISTINCT FROM 'UNASSIGNED' THEN
   SELECT id INTO drawer FROM cash_sessions WHERE closed_at IS NULL;
 END IF;
 IF source_type='DRAWER' AND (drawer IS NULL OR business_day<>(event_time AT TIME ZONE 'Asia/Colombo')::date)
 THEN RAISE EXCEPTION 'Active drawer and current day required' USING ERRCODE='23514'; END IF;
 INSERT INTO cash_movements(session_id,kind,source_id,amount,actor_id,occurred_at,business_date)
 VALUES(drawer,event_kind,origin,delta,actor,event_time,business_day);
 RETURN NEW;
END $$;
CREATE TRIGGER cash_collection AFTER INSERT ON payments FOR EACH ROW EXECUTE FUNCTION assign_cash_event();
CREATE TRIGGER cash_return AFTER INSERT ON reversal_payments FOR EACH ROW EXECUTE FUNCTION assign_cash_event();
CREATE TRIGGER cash_expense AFTER INSERT OR UPDATE ON expenses FOR EACH ROW EXECUTE FUNCTION assign_cash_event();
CREATE TRIGGER cash_expense_reversal AFTER INSERT ON expense_reversals FOR EACH ROW EXECUTE FUNCTION assign_cash_event();
COMMIT;
