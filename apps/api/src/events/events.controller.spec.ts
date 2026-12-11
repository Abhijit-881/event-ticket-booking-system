import { Test } from '@nestjs/testing';
import { EventsController } from './events.controller';
import { EventsService } from './events.service';

describe('EventsController PUT', () => {
  const id = '1e5319af-ce6d-41e4-92d0-3126d22b57f7';
  const replacement = {
    eventCode: 'CONCERT-2030',
    name: 'Concert',
    venue: 'Civic Hall',
    category: 'Music',
    eventDate: '2090-05-01T12:00:00Z',
    ticketPrice: 25,
    totalSeats: 50,
  };
  const update = jest.fn();
  let controller: EventsController;

  beforeEach(async () => {
    update.mockReset();
    const module = await Test.createTestingModule({
      controllers: [EventsController],
      providers: [{ provide: EventsService, useValue: { update } }],
    }).compile();
    controller = module.get(EventsController);
  });

  it('passes the complete replacement through the existing update service', async () => {
    const input = { ...replacement, description: 'New description' };
    const updated = { id, ...input, availableSeats: 50 };
    update.mockResolvedValue(updated);

    await expect(controller.replace(id, input)).resolves.toEqual(updated);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(id, input);
  });

  it('clears an omitted description during replacement', async () => {
    await controller.replace(id, replacement);
    expect(update).toHaveBeenCalledWith(id, {
      ...replacement,
      description: '',
    });
  });
});
