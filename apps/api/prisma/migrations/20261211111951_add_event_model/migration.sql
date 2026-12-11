BEGIN;

-- CreateTable
CREATE TABLE "Event" (
    "id" UUID NOT NULL,
    "eventCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "venue" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "eventDate" TIMESTAMPTZ(3) NOT NULL,
    "ticketPrice" DECIMAL(12,2) NOT NULL,
    "totalSeats" INTEGER NOT NULL,
    "availableSeats" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Event_ticket_price_nonnegative"
        CHECK ("ticketPrice" >= 0 AND "ticketPrice" <> 'NaN'::numeric),
    CONSTRAINT "Event_total_seats_positive" CHECK ("totalSeats" > 0),
    CONSTRAINT "Event_available_seats_in_range"
        CHECK ("availableSeats" BETWEEN 0 AND "totalSeats")
);

-- CreateIndex
CREATE UNIQUE INDEX "Event_eventCode_key" ON "Event"("eventCode");

-- CreateIndex
CREATE INDEX "Event_eventDate_idx" ON "Event"("eventDate");

-- CreateIndex
CREATE INDEX "Event_category_eventDate_idx" ON "Event"("category", "eventDate");

-- Initialize seat inventory before PostgreSQL checks the new row.
CREATE FUNCTION initialize_event_available_seats() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    NEW."availableSeats" := NEW."totalSeats";
    RETURN NEW;
END;
$$;

CREATE TRIGGER "Event_initialize_available_seats"
    BEFORE INSERT ON "Event"
    FOR EACH ROW EXECUTE FUNCTION initialize_event_available_seats();

COMMIT;
