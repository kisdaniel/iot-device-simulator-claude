import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Az eszköz típusfüggő futási állapota JSON-ként (pl. a 3EM-63 mérőcsatornái);
 * a kapcsolók és a hőmérők továbbra is saját táblában élnek.
 */
export class DeviceState1796700000000 implements MigrationInterface {
  name = 'DeviceState1796700000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "devices" ADD COLUMN "state" text`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "devices" DROP COLUMN "state"`);
  }
}
