import { Module } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { z } from 'zod';
import api from './api';
import { createApp } from './create-app';

describe('raw input', () => {
  test('raw input is available in the handler', async () => {
    const testEndpoint = api.mutation({
      route: '/test',
      input: z.object({
        name: z.string(),
      }),
      handler: (params) => {
        return {
          input: params.input,
          rawInput: params.rawInput,
        };
      },
    });
    @Module({
      controllers: [testEndpoint],
    })
    class TestModule {}

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [TestModule],
    }).compile();

    const { app } = await createApp(moduleFixture);
    try {
      const req = request(app.getHttpServer());

      await req
        .post('/test')
        .send({
          name: 'John',
          age: 30,
        })
        .expect(200)
        .then((resp) => {
          expect(resp.body).toEqual({
            input: {
              name: 'John',
            },
            rawInput: {
              name: 'John',
              age: 30,
            },
          });
        });
    } finally {
      await app.close();
    }
  });
});
