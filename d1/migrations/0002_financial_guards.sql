-- All financial transitions execute within a single SQLite statement and its
-- triggers. No interactive Prisma transactions or process-local locks are used.
CREATE TRIGGER store_quota BEFORE INSERT ON Store BEGIN
 SELECT RAISE(ABORT,'STORE_QUOTA_EXCEEDED') WHERE
  (SELECT COUNT(*) FROM Store WHERE tenantId=NEW.tenantId)>=COALESCE((SELECT p.stores FROM Subscription s JOIN Plan p ON p.id=CASE WHEN s.expiresAt IS NOT NULL AND s.expiresAt<=strftime('%Y-%m-%dT%H:%M:%f+00:00','now') THEN 'free' ELSE s.planId END WHERE s.tenantId=NEW.tenantId),0);
END;

CREATE TRIGGER payment_insert_guard BEFORE INSERT ON Payment BEGIN
 SELECT RAISE(ABORT,'READER_UNAVAILABLE') WHERE NEW.environment<>'SANDBOX' OR NOT EXISTS(SELECT 1 FROM Store WHERE id=NEW.storeId AND tenantId=NEW.tenantId AND active=1 AND environment='SANDBOX');
 SELECT RAISE(ABORT,'ACCOUNT_NOT_FOUND') WHERE NOT EXISTS(SELECT 1 FROM BankAccount WHERE id=NEW.accountId AND tenantId=NEW.tenantId AND storeId=NEW.storeId AND fingerprint=NEW.fingerprint AND active=1 AND NEW.baseSatang>=minSatang AND NEW.totalSatang<=maxSatang);
 SELECT RAISE(ABORT,'QUOTA_EXCEEDED') WHERE
  (SELECT COUNT(*) FROM Payment WHERE tenantId=NEW.tenantId AND createdAt>=strftime('%Y-%m-%dT%H:%M:%f+00:00','now','start of month'))>=COALESCE((SELECT p.quota FROM Subscription s JOIN Plan p ON p.id=CASE WHEN s.expiresAt IS NOT NULL AND s.expiresAt<=strftime('%Y-%m-%dT%H:%M:%f+00:00','now') THEN 'free' ELSE s.planId END WHERE s.tenantId=NEW.tenantId),0);
 SELECT RAISE(ABORT,'AMOUNT_SLOT_UNAVAILABLE') WHERE EXISTS(SELECT 1 FROM AmountLease WHERE fingerprint=NEW.fingerprint AND totalSatang=NEW.totalSatang AND availableAt>NEW.createdAt);
END;

CREATE TRIGGER payment_reserve AFTER INSERT ON Payment BEGIN
 INSERT INTO AmountLease(fingerprint,totalSatang,paymentId,availableAt) VALUES(NEW.fingerprint,NEW.totalSatang,NEW.id,strftime('%Y-%m-%dT%H:%M:%f+00:00',NEW.expiresAt,'+1 day'))
 ON CONFLICT(fingerprint,totalSatang) DO UPDATE SET paymentId=excluded.paymentId,availableAt=excluded.availableAt;
 INSERT INTO WebhookDelivery(id,tenantId,storeId,event,payload)
 SELECT lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-a'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6))),NEW.tenantId,NEW.storeId,'payment.created',
 json_object('event','payment.created','payment_id',NEW.id,'status',NEW.status,'environment',NEW.environment,'total_amount',CAST(NEW.totalSatang/100 AS TEXT)||'.'||substr('00'||CAST(NEW.totalSatang%100 AS TEXT),-2),'currency','THB')
 WHERE EXISTS(SELECT 1 FROM Store WHERE id=NEW.storeId AND tenantId=NEW.tenantId AND webhookUrl IS NOT NULL);
END;

CREATE TRIGGER payment_immutable BEFORE UPDATE OF tenantId,storeId,accountId,fingerprint,baseSatang,totalSatang,environment,reference,idempotencyKey,requestHash ON Payment BEGIN
 SELECT RAISE(ABORT,'PAYMENT_IMMUTABLE');
END;

CREATE TRIGGER payment_transition_guard BEFORE UPDATE OF status ON Payment WHEN OLD.status<>NEW.status BEGIN
 SELECT RAISE(ABORT,'PAYMENT_NOT_PENDING') WHERE OLD.status<>'PENDING';
 SELECT RAISE(ABORT,'PAYMENT_NOT_PENDING') WHERE NEW.status='PAID' AND NOT EXISTS(
  SELECT 1 FROM BankEvent WHERE paymentId=OLD.id AND tenantId=OLD.tenantId AND storeId=OLD.storeId AND fingerprint=OLD.fingerprint AND amountSatang=OLD.totalSatang AND source='SYNTHETIC_SANDBOX' AND environment='SANDBOX' AND result='MATCHED'
  AND occurredAt>=OLD.createdAt AND occurredAt<=OLD.expiresAt AND OLD.expiresAt>strftime('%Y-%m-%dT%H:%M:%f+00:00','now'));
END;

CREATE TRIGGER payment_status_outbox AFTER UPDATE OF status ON Payment WHEN OLD.status<>NEW.status BEGIN
 INSERT INTO WebhookDelivery(id,tenantId,storeId,event,payload)
 SELECT lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-a'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6))),NEW.tenantId,NEW.storeId,'payment.'||lower(NEW.status),
 json_object('event','payment.'||lower(NEW.status),'payment_id',NEW.id,'status',NEW.status,'environment',NEW.environment,'total_amount',CAST(NEW.totalSatang/100 AS TEXT)||'.'||substr('00'||CAST(NEW.totalSatang%100 AS TEXT),-2),'currency','THB')
 WHERE EXISTS(SELECT 1 FROM Store WHERE id=NEW.storeId AND tenantId=NEW.tenantId AND webhookUrl IS NOT NULL);
END;

CREATE TRIGGER bank_event_guard BEFORE INSERT ON BankEvent BEGIN
 SELECT RAISE(ABORT,'READER_UNAVAILABLE') WHERE NEW.environment<>'SANDBOX' OR NEW.source<>'SYNTHETIC_SANDBOX' OR NOT EXISTS(SELECT 1 FROM Store WHERE id=NEW.storeId AND tenantId=NEW.tenantId AND environment='SANDBOX' AND active=1);
 SELECT RAISE(ABORT,'INVALID_MATCH') WHERE NEW.result='MATCHED' AND (NEW.paymentId IS NULL OR NOT EXISTS(
  SELECT 1 FROM Payment WHERE id=NEW.paymentId AND tenantId=NEW.tenantId AND storeId=NEW.storeId AND fingerprint=NEW.fingerprint AND totalSatang=NEW.amountSatang AND status='PENDING' AND environment='SANDBOX' AND createdAt<=NEW.occurredAt AND expiresAt>=NEW.occurredAt AND expiresAt>NEW.createdAt));
END;

CREATE TRIGGER bank_event_match AFTER INSERT ON BankEvent WHEN NEW.result='MATCHED' BEGIN
 UPDATE Payment SET status='PAID',paidAt=NEW.createdAt WHERE id=NEW.paymentId AND tenantId=NEW.tenantId AND storeId=NEW.storeId AND status='PENDING';
 INSERT INTO "Transaction"(id,tenantId,paymentId,eventId,amountSatang,environment,createdAt)
 SELECT lower(hex(randomblob(4)))||'-'||lower(hex(randomblob(2)))||'-4'||substr(lower(hex(randomblob(2))),2)||'-a'||substr(lower(hex(randomblob(2))),2)||'-'||lower(hex(randomblob(6))),NEW.tenantId,NEW.paymentId,NEW.id,NEW.amountSatang,NEW.environment,NEW.createdAt WHERE changes()=1;
END;

CREATE TRIGGER transaction_tenant_guard BEFORE INSERT ON "Transaction" BEGIN
 SELECT RAISE(ABORT,'INVALID_TRANSACTION') WHERE NOT EXISTS(SELECT 1 FROM Payment p JOIN BankEvent e ON e.paymentId=p.id WHERE p.id=NEW.paymentId AND p.tenantId=NEW.tenantId AND e.tenantId=NEW.tenantId AND e.id=NEW.eventId AND e.result='MATCHED' AND p.status='PAID' AND p.totalSatang=NEW.amountSatang AND p.environment=NEW.environment);
END;
