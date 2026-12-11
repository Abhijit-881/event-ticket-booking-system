import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { BookTicketsDto } from './book-tickets.dto';

describe('BookTicketsDto', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const metadata = { type: 'body', metatype: BookTicketsDto } as const;

  it.each([1, 2, 2_147_483_647])('accepts %i tickets', async (tickets) => {
    await expect(pipe.transform({ tickets }, metadata)).resolves.toEqual({
      tickets,
    });
  });

  it.each([
    ['missing tickets', {}],
    ['zero tickets', { tickets: 0 }],
    ['negative tickets', { tickets: -1 }],
    ['decimal tickets', { tickets: 1.5 }],
    ['string tickets', { tickets: '2' }],
    ['null tickets', { tickets: null }],
    ['an array body', [{ tickets: 2 }]],
    [
      'a quantity outside the database integer range',
      { tickets: 2_147_483_648 },
    ],
    ['an unknown field', { tickets: 2, extra: true }],
    ['a client-supplied user ID', { tickets: 2, userId: 'untrusted' }],
  ])('rejects %s', async (_label, input) => {
    await expect(pipe.transform(input, metadata)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
