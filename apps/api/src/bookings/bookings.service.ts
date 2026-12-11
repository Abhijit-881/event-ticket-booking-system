import {
  ConflictException,
  Injectable,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

type BookingRequest = {
  userId: string;
  eventId: string;
  tickets: number;
};

@Injectable()
export class BookingsService {
  constructor(private readonly prisma: PrismaService) {}

  async book({ eventId, tickets }: BookingRequest): Promise<never> {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: { eventDate: true, availableSeats: true },
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }
    if (event.eventDate.getTime() <= Date.now()) {
      throw new ConflictException('Event has already started');
    }
    if (tickets > event.availableSeats) {
      throw new ConflictException('Insufficient available seats');
    }

    throw new NotImplementedException(
      'Booking creation is not implemented yet',
    );
  }
}
