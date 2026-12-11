BEGIN;

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('CONFIRMED', 'CANCELLED');

-- CreateTable
CREATE TABLE "Booking" (
    "id" UUID NOT NULL,
    "bookingCode" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "ticketPrice" DECIMAL(12,2) NOT NULL,
    "totalAmount" DECIMAL(22,2) NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'CONFIRMED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Booking_bookingCode_key" ON "Booking"("bookingCode");

-- CreateIndex
CREATE INDEX "Booking_userId_createdAt_id_idx" ON "Booking"("userId", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Booking_eventId_status_idx" ON "Booking"("eventId", "status");

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Add booking checks. The btrim character set is Unicode White_Space.
ALTER TABLE "Booking"
    ADD CONSTRAINT "Booking_quantity_positive"
        CHECK ("quantity" > 0),
    ADD CONSTRAINT "Booking_ticket_price_nonnegative"
        CHECK ("ticketPrice" >= 0 AND "ticketPrice" <> 'NaN'::numeric),
    ADD CONSTRAINT "Booking_total_amount_nonnegative"
        CHECK ("totalAmount" >= 0 AND "totalAmount" <> 'NaN'::numeric),
    ADD CONSTRAINT "Booking_total_amount_matches_quantity"
        CHECK ("totalAmount" = "ticketPrice" * "quantity"::numeric),
    ADD CONSTRAINT "Booking_booking_code_not_blank"
        CHECK (btrim("bookingCode", U&'\0009\000A\000B\000C\000D\0020\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000') <> '');

COMMIT;
