import { Controller, Get, Module } from '@nestjs/common';
import { createTrip } from '@snaptrip/shared';

@Controller('api')
export class HealthController {
  @Get('health')
  health() {
    // Runs shared code, which proves the compiled API can load the shared package.
    const { schemaVersion } = createTrip({
      id: 'health',
      mutationId: 'health',
      newId: () => 'day',
    });
    return {
      status: 'ok',
      release: process.env.RELEASE_SHA ?? 'dev',
      tripSchemaVersion: schemaVersion,
    };
  }
}

@Module({ controllers: [HealthController] })
export class AppModule {}
