import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Response } from 'express';
import { SimulationService } from '../simulation/simulation.service.js';
import { solarApi } from './solar-api.js';

/**
 * A szimulált Fronius GEN24 inverterek Solar API-ja (HTTP, JSON), eszközönként
 * külön útvonal-előtaggal: /api/fronius/<deviceId>/solar_api/v1/<végpont>. A valós
 * eszköz címe (http://<inverter>) helyére ez az előtag kerül, pl. az energiamonitor
 * `host` beállításába. Lekapcsolt eszközre 503 a válasz (mint az elérhetetlen inverter).
 */
@ApiExcludeController()
@Controller('fronius/:deviceId')
export class FroniusController {
  constructor(private readonly simulation: SimulationService) {}

  @Get('solar_api/v1/:endpoint')
  v1(
    @Param('deviceId') deviceId: string,
    @Param('endpoint') endpoint: string,
    @Query() query: Record<string, unknown>,
    @Res() res: Response,
  ): void {
    this.serve(deviceId, endpoint, query, res);
  }

  @Get('solar_api/GetAPIVersion.cgi')
  version(@Param('deviceId') deviceId: string, @Res() res: Response): void {
    this.serve(deviceId, 'GetAPIVersion.cgi', {}, res);
  }

  private serve(
    deviceId: string,
    endpoint: string,
    query: Record<string, unknown>,
    res: Response,
  ): void {
    const device = this.simulation
      .runningDevices()
      .find((d) => d.device.fronius?.deviceId === deviceId);
    if (!device) {
      res.status(404).json({ error: `Nincs Fronius eszköz: ${deviceId}` });
      return;
    }
    if (device.status !== 'online') {
      res.status(503).json({ error: 'Az inverter le van kapcsolva.' });
      return;
    }
    const body = solarApi(device.device, endpoint, query, new Date());
    const search = new URLSearchParams(
      Object.entries(query).map(([k, v]) => [k, String(v)]),
    ).toString();
    const request = `GET /solar_api/${endpoint === 'GetAPIVersion.cgi' ? '' : 'v1/'}${endpoint}${search ? `?${search}` : ''}`;
    if (body === null) {
      res.status(404).json({ error: `Ismeretlen végpont: ${endpoint}` });
      return;
    }
    device.logHttp(request, body);
    res.status(200).json(body);
  }
}
