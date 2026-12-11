import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isISO8601 } from 'class-validator';
import type { SearchEventsQueryDto } from './dto/search-events-query.dto';

function parseDate(value: string | undefined, field: 'startDate' | 'endDate') {
  if (value === undefined) return undefined;
  const invalidDateMessage = `${field} must be a valid ISO 8601 date`;
  if (
    value.trim() !== value ||
    !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value) ||
    !isISO8601(value, { strict: true, strictSeparator: true })
  ) {
    throw new BadRequestException(invalidDateMessage);
  }

  let dateTime = value;
  if (value.length === 10) {
    dateTime += field === 'endDate' ? 'T23:59:59.999Z' : 'T00:00:00.000Z';
  } else if (/[+-]\d{2}$/.test(value)) {
    dateTime += ':00';
  } else if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) {
    dateTime += 'Z';
  }

  const date = new Date(dateTime);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException(invalidDateMessage);
  }
  return date;
}

function parsePrice(value: string | undefined, field: 'minPrice' | 'maxPrice') {
  if (value === undefined) return undefined;
  if (value.trim() !== value || !/^\d+(?:\.\d+)?$/.test(value)) {
    throw new BadRequestException(`${field} must be a nonnegative decimal`);
  }
  return new Prisma.Decimal(value);
}

function containsIgnoringCase(value: string): Prisma.StringFilter {
  return { contains: value.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' };
}

export function eventSearchWhere(
  query: SearchEventsQueryDto,
): Prisma.EventWhereInput {
  const start = parseDate(query.startDate, 'startDate');
  const end = parseDate(query.endDate, 'endDate');
  const min = parsePrice(query.minPrice, 'minPrice');
  const max = parsePrice(query.maxPrice, 'maxPrice');
  if (start && end && start > end) {
    throw new BadRequestException('startDate must not be later than endDate');
  }
  if (min && max && min.greaterThan(max)) {
    throw new BadRequestException('minPrice must not be greater than maxPrice');
  }

  const where: Prisma.EventWhereInput = {};
  if (query.name !== undefined) where.name = containsIgnoringCase(query.name);
  if (query.venue !== undefined)
    where.venue = containsIgnoringCase(query.venue);
  if (query.category !== undefined) where.category = query.category;
  if (start || end) where.eventDate = { gte: start, lte: end };
  if (min || max) where.ticketPrice = { gte: min, lte: max };
  return where;
}
