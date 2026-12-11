import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateEventDto } from './create-event.dto';

describe('CreateEventDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const validEvent = {
    eventCode: 'SUMMER-2030',
    name: 'Summer Concert',
    venue: 'Civic Hall',
    category: 'Music',
    eventDate: '2030-07-02T09:00:00+05:30',
    ticketPrice: 125.5,
    totalSeats: 50,
  };
  const now = '2030-07-01T12:00:00.000Z';

  beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(Date.parse(now)));
  afterEach(() => jest.restoreAllMocks());

  function validate(body: Record<string, unknown>) {
    return pipe.transform(body, { type: 'body', metatype: CreateEventDto });
  }

  it.each([
    ['an omitted description', {}],
    ['a text description', { description: 'Outdoor show' }],
    ['an empty description', { description: '' }],
    [
      'Unicode event text',
      { name: 'Concert 🎵', description: 'Live music 🎵' },
    ],
    ['a free event', { ticketPrice: 0 }],
    ['a future calendar date', { eventDate: '2030-07-02' }],
  ])('accepts %s', async (_label, overrides) => {
    const body = { ...validEvent, ...overrides };
    await expect(validate(body)).resolves.toEqual(body);
  });

  describe.each(['eventCode', 'name', 'venue', 'category'])('%s', (field) => {
    it.each([undefined, null, '', ' \t ', 123])('rejects %p', async (value) => {
      await expect(
        validate({ ...validEvent, [field]: value }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  it.each([
    ['null description', { description: null }],
    ['non-string description', { description: 123 }],
    ['an embedded null in the name', { name: 'Concert\u0000name' }],
    ['an embedded null in the description', { description: 'Live\u0000music' }],
    ['missing event date', { eventDate: undefined }],
    ['malformed event date', { eventDate: 'not-a-date' }],
    ['impossible calendar date', { eventDate: '2032-02-30T10:00:00Z' }],
    ['incomplete calendar date', { eventDate: '2032' }],
    ['past event date', { eventDate: '2030-06-30T12:00:00Z' }],
    ['event date equal to the current instant', { eventDate: now }],
    [
      'event date in the past after applying its offset',
      { eventDate: '2030-07-01T17:00:00+06:00' },
    ],
    ['numeric event date', { eventDate: 1900000000000 }],
    ['missing ticket price', { ticketPrice: undefined }],
    ['negative ticket price', { ticketPrice: -0.01 }],
    ['NaN ticket price', { ticketPrice: NaN }],
    ['infinite ticket price', { ticketPrice: Infinity }],
    ['string ticket price', { ticketPrice: '125.5' }],
    ['missing seat count', { totalSeats: undefined }],
    ['zero seats', { totalSeats: 0 }],
    ['negative seats', { totalSeats: -1 }],
    ['fractional seats', { totalSeats: 1.5 }],
    ['string seat count', { totalSeats: '50' }],
    ['infinite seat count', { totalSeats: Infinity }],
  ])('rejects %s', async (_label, overrides) => {
    await expect(
      validate({ ...validEvent, ...overrides }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    ['id', 'a-client-id'],
    ['availableSeats', 50],
    ['createdAt', now],
    ['updatedAt', now],
    ['unexpected', 'value'],
  ])('rejects the undeclared property %s', async (property, value) => {
    await expect(
      validate({ ...validEvent, [property]: value }),
    ).rejects.toMatchObject({
      response: {
        statusCode: 400,
        message: [`property ${property} should not exist`],
      },
    });
  });
});
