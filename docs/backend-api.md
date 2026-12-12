# Backend API reference

The examples use `http://localhost:3000`. Send JSON request bodies with `Content-Type: application/json`. For authenticated operations send `Authorization: Bearer <accessToken>` using the token from login. An absent, invalid, or expired token returns `401`. An authenticated caller without the required role receives `403`. `USER` and `ADMIN` can both use authenticated routes without an admin role requirement. Request validation returns `400` for invalid DTO fields or UUIDs, and JSON DTOs reject undeclared fields.

Paths listed together are aliases for the same handler. Substitute the event or booking UUID in `:id`. Example dates and IDs are illustrative. Use the returned IDs when chaining requests, and choose future event dates when writing events.

## Authentication

| Method and path | Access | Request | Success | Other expected errors |
| --- | --- | --- | --- | --- |
| `POST /api/auth/register`, `POST /api/v1/users/register` | Public | Registration JSON below | `201`, user object | `400` invalid input, `409` duplicate email, `429` rate limit |
| `POST /api/auth/login`, `POST /api/v1/auth/login` | Public | Login JSON below | `200`, user object plus `accessToken` | `400` invalid input, `401` invalid credentials, `429` rate limit |
| `GET /api/v1/auth/me` | Bearer, `USER` or `ADMIN` | No body or parameters | `200`, user object | `401` unauthorized |
| `GET /api/v1/admin/me` | Bearer, `ADMIN` | No body or parameters | `200`, user object with role `ADMIN` | `401` unauthorized, `403` forbidden |

Registration requires a nonblank name, valid email, and password with at least 8 characters and at most 72 UTF-8 bytes. The server assigns `USER`. The request schema has no `role` field. Passwords are stored as bcrypt hashes with cost 12. Login requires a valid email and a nonempty password. Unknown accounts and incorrect passwords return the same `401` message. Rate-limited responses include `Retry-After` in seconds. See [rate-limit configuration](backend-setup.md#configure-the-environment).

Registration request

```json
{"name":"Example Reviewer","email":"reviewer@example.invalid","password":"ExampleOnly-Password"}
```

Login request

```json
{"email":"reviewer@example.invalid","password":"ExampleOnly-Password"}
```

Example user object for registration or `GET /api/v1/auth/me`

```json
{
  "id": "4501cf58-2e68-4031-a606-0a5b0d1c3363",
  "name": "Example Reviewer",
  "email": "reviewer@example.invalid",
  "role": "USER",
  "createdAt": "2030-04-01T12:00:00.000Z"
}
```

Login returns these same fields plus `"accessToken": "<signed JWT>"`. The token is signed with HS256, identifies the user by `sub`, and expires according to `JWT_EXPIRES_IN_SECONDS`. Protected routes verify the token and load the current user and role from the database. User responses omit password hashes. The admin identity endpoint returns the same fields with `role` set to `ADMIN`.

## Events

| Method and path | Access | Example request parameters or body | Success | Other expected errors |
| --- | --- | --- | --- | --- |
| `POST /api/events`, `POST /api/v1/events` | Bearer, `ADMIN` | Full event JSON below | `201`, event object | `400` invalid input, `409` duplicate code |
| `GET /api/events`, `GET /api/v1/events` | Bearer, `USER` or `ADMIN` | `?page=1&limit=20` | `200`, paginated event object | `400` invalid pagination |
| `GET /api/events/search`, `GET /api/v1/events/search` | Bearer, `USER` or `ADMIN` | `?name=concert&category=Music&startDate=2090-05-01&maxPrice=30&page=1&limit=10` | `200`, same pagination format | `400` invalid filter, range or pagination |
| `GET /api/v1/events/:id` | Public | Event UUID, no body | `200`, event object | `400` invalid UUID, `404` missing event |
| `PUT /api/events/:id`, `PUT /api/v1/events/:id` | Bearer, `ADMIN` | Event UUID and full event JSON below | `200`, updated event object | `400` invalid input or capacity, `404` missing event, `409` duplicate code |
| `PATCH /api/v1/events/:id` | Bearer, `ADMIN` | Event UUID and partial body, e.g. `{"venue":"Main Hall"}` | `200`, updated event object | `400` empty body, invalid input or capacity, `404` missing event, `409` duplicate code |
| `DELETE /api/events/:id`, `DELETE /api/v1/events/:id` | Bearer, `ADMIN` | Event UUID, no body | `204`, empty body | `400` invalid UUID, `404` missing event, `409` referenced by a booking |

Full event JSON for `POST` or `PUT`

```json
{
  "eventCode": "CONCERT-001",
  "name": "Evening Concert",
  "description": "A chamber music performance",
  "venue": "Civic Hall",
  "category": "Music",
  "eventDate": "2090-05-01T19:30:00+05:30",
  "ticketPrice": 19.95,
  "totalSeats": 10
}
```

`eventCode`, `name`, `venue`, and `category` require nonblank text. `description` is optional and defaults to an empty string on create or full replacement. `PATCH` preserves omitted fields and requires at least one supplied field. `eventDate` must be strictly in the future when supplied to a write endpoint. Use ISO 8601. Full timestamps require `Z` or an explicit offset such as `+05:30`, `+05`, or `-04:00`. A valid `YYYY-MM-DD` value represents UTC midnight. `ticketPrice` is a JSON number from 0 to 9,999,999,999.99 with at most two decimal places. `totalSeats` is an integer from 1 to 2,147,483,647. Capacity updates cannot go below the number of unavailable seats. The server manages `id`, `availableSeats`, `createdAt`, and `updatedAt`.

Example event object after creation. Retrieval and updates return the same fields with the stored values.

```json
{
  "id": "3cc05d95-b0ef-498e-80b0-edb6af4eb7c8",
  "eventCode": "CONCERT-001",
  "name": "Evening Concert",
  "description": "A chamber music performance",
  "venue": "Civic Hall",
  "category": "Music",
  "eventDate": "2090-05-01T14:00:00.000Z",
  "ticketPrice": "19.95",
  "totalSeats": 10,
  "availableSeats": 10,
  "createdAt": "2030-04-01T12:00:00.000Z",
  "updatedAt": "2030-04-01T12:00:00.000Z"
}
```

Lists include only events that have yet to start. Search without filters uses that same upcoming list. When filters are present, search can also return past events. `name` and `venue` match case-insensitive substrings, `category` matches exactly, and all supplied filters are combined. `minPrice` and `maxPrice` are inclusive nonnegative decimal query strings. `startDate` and `endDate` are inclusive, and full timestamps need an explicit timezone. For date-only filters the start is `00:00:00.000Z` and the end is `23:59:59.999Z`. URL-encode literal plus signs in timezone offsets as `%2B`.

Both list and search sort by `eventDate` then `id` ascending. `page` starts at 1 and `limit` defaults to 20 with a maximum of 100. Both must be positive integers, and oversized offsets return `400`. For example, an empty first page returns `{"data":[],"meta":{"total":0,"page":1,"limit":20,"totalPages":0}}`. Nonempty responses put event objects in `data`.

Any reference from `Booking` blocks event deletion, including a cancelled booking. A blocked delete preserves the event, booking history, and available seats. A successful delete has no response body.

## Bookings and admin seat management

| Method and path | Access | Example request parameters or body | Success | Other expected errors |
| --- | --- | --- | --- | --- |
| `POST /api/events/:id/book`, `POST /api/v1/events/:id/book` | Bearer, `USER` or `ADMIN` | Event UUID and `{"tickets":2}` | `201`, booking object | `400` invalid UUID or quantity, `404` missing event, `409` event started or insufficient seats |
| `GET /api/bookings/me`, `GET /api/v1/bookings/me` | Bearer, `USER` or `ADMIN` | No body or parameters | `200`, array of booking history objects | `401` unauthorized |
| `POST /api/bookings/:id/cancel`, `POST /api/v1/bookings/:id/cancel` | Bearer, booking owner | Booking UUID, no body required | `200`, booking object with `CANCELLED` status | `400` invalid UUID, `404` missing or foreign booking, `409` already cancelled or event started |
| `POST /api/events/:id/add-seats`, `POST /api/v1/events/:id/add-seats` | Bearer, `ADMIN` | Event UUID and `{"seats":5}` | `200`, updated event object | `400` invalid input or resulting capacity too large, `404` missing event |

`tickets` and `seats` require JSON integers from 1 to 2,147,483,647. Strings such as `"2"` are rejected. Booking uses the authenticated user ID and snapshots the current ticket price. At the event start instant, booking and cancellation are both closed. Cancellation restores seats once and retains the booking row. Add-seats increases total and available seats by the same amount, preserving the number of unavailable seats. For the 10-seat event above after a two-ticket purchase, adding five seats yields `totalSeats: 15` and `availableSeats: 13` in the returned event object.

Example booking object after purchase. Cancellation returns the same fields with the saved `CANCELLED` status and updated timestamp. Monetary values in responses are decimal strings.

```json
{
  "id": "1d6b5d0c-1c9a-4537-87bf-cc760bdc245f",
  "bookingCode": "72757b72-204c-4cac-82e8-db12d34b9e3a",
  "userId": "4501cf58-2e68-4031-a606-0a5b0d1c3363",
  "eventId": "3cc05d95-b0ef-498e-80b0-edb6af4eb7c8",
  "quantity": 2,
  "ticketPrice": "19.95",
  "totalAmount": "39.9",
  "status": "CONFIRMED",
  "createdAt": "2030-04-01T12:00:00.000Z",
  "updatedAt": "2030-04-01T12:00:00.000Z"
}
```

Example `GET /api/bookings/me` response. The array includes the caller's confirmed and cancelled bookings ordered by `createdAt` then `id` descending. An account with no bookings receives `[]`.

```json
[
  {
    "id": "1d6b5d0c-1c9a-4537-87bf-cc760bdc245f",
    "bookingCode": "72757b72-204c-4cac-82e8-db12d34b9e3a",
    "eventId": "3cc05d95-b0ef-498e-80b0-edb6af4eb7c8",
    "event": {
      "id": "3cc05d95-b0ef-498e-80b0-edb6af4eb7c8",
      "name": "Evening Concert",
      "venue": "Civic Hall",
      "eventDate": "2090-05-01T14:00:00.000Z"
    },
    "quantity": 2,
    "ticketPrice": "19.95",
    "totalAmount": "39.9",
    "status": "CANCELLED",
    "createdAt": "2030-04-01T12:00:00.000Z"
  }
]
```
