import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [AppController],
        providers: [AppService],
      }).compile();

    appController = module.get<AppController>(AppController);
  });

  it('should return a healthy application status', () => {
    expect(appController.getHealth()).toEqual({
      status: 'ok',
      message: 'Salon POS API is running',
      version: '0.1.0',
      timestamp: expect.any(String),
    });
  });
});
