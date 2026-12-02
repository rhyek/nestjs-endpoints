import type { INestApplication } from '@nestjs/common';
import { ApplicationConfig, ModulesContainer } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { clientDocument } from '../../../nestjs-endpoints/dist/codegen/document.js';
import { collectDescriptors } from '../../../nestjs-endpoints/dist/descriptors.js';
import { mergeSharedSchemas } from '../../../nestjs-endpoints/dist/shared-schemas.js';
import { AppModule } from '../src/app.module';
import { createApp } from './create-app';
import { expectSameDocument, withReachedComponents } from './documents';
import { openApiDocument } from './openapi-document';

// The document a client is generated from is the app's own, as `SwaggerModule.createDocument()`
// builds it, for every endpoint of the app without `@nestjs/swagger` decorators of its own.

let app: INestApplication;
beforeAll(async () => {
  const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
  ({ app } = await createApp(moduleFixture));
});
afterAll(() => app.close());

test("codegen's document of the app is the app's own, but for the endpoint with decorators of its own", () => {
  const own = openApiDocument(app, (builder) => builder.setOpenAPIVersion('3.1.1'));
  const descriptors = collectDescriptors(app.get(ModulesContainer), app.get(ApplicationConfig));
  // `traced` has decorators of its own, one of which leaves it out of the app's document.
  const plain = descriptors.filter((d) => d.operationId !== 'Traced');
  expect(plain).toHaveLength(descriptors.length - 1);

  // The app's endpoints, without the operations of its plain controllers, and the components
  // those reach.
  const endpoints = withReachedComponents({
    ...own,
    paths: Object.fromEntries(
      Object.entries(own.paths).filter(([, methods]) =>
        Object.values(methods).some((operation) => 'x-endpoint-kind' in operation),
      ),
    ),
  } as never);
  expect(Object.keys(endpoints.paths)).not.toEqual(Object.keys(own.paths));
  expect(Object.keys(endpoints.components!.schemas!).length).toBeGreaterThan(50);

  const codegen = clientDocument(plain, mergeSharedSchemas(descriptors));
  expect(Object.keys(codegen.paths).length).toBeGreaterThan(50);
  expectSameDocument(endpoints as never, codegen);
});
