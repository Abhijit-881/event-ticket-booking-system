-- Include these checks after CREATE TABLE "Booking" in the Step 8.4 migration.
-- The btrim character set is Unicode White_Space, independent of database locale.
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
