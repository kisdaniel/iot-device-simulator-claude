import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Egyfázisú eszköz fázisa (L1, L2, L3); a meglévő egyfázisú eszközök L1-et kapnak,
 * a háromfázisúak (Shelly 3EM-63, háromfázisú Fronius) NULL-t.
 */
export class DevicePhase1797000000000 implements MigrationInterface {
  name = 'DevicePhase1797000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "devices" ADD COLUMN "phase" varchar(2)`,
    );
    await queryRunner.query(
      `UPDATE "devices" SET "phase" = 'L1'
       WHERE "type" <> 'shelly-3em-63'
         AND NOT ("type" = 'fronius-gen24' AND json_extract("config", '$.phases') = 3)`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "devices" DROP COLUMN "phase"`);
  }
}
