import { writeFile } from 'node:fs/promises';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { setupCodegen } from 'nestjs-endpoints';
import { AppModule } from './app.module';

async function bootstrap() {
  // `venues/$venueId` is beside routes with a name there: Express answers a URL with the
  // first route registered that matches it, and NestJS registers names first with this.
  const app = await NestFactory.create(AppModule, { routeResolutionStrategy: 'specificity' });
  app.enableCors({
    origin: '*',
  });
  // The OpenAPI document is the app's own to build: the endpoints carry what it needs.
  const document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
  await writeFile(process.cwd() + '/openapi.json', JSON.stringify(document, null, 2));
  await setupCodegen(app, {
    clients: [
      {
        type: 'axios',
        outputFile: process.cwd() + '/generated/axios-client.ts',
      },
      {
        type: 'react-query',
        outputFile: process.cwd() + '/generated/react-query-client.tsx',
      },
    ],
    forceGenerate: true,
  });
  // Whoever runs the app gives it its port, from the repository's table of ports (ports.ts at its
  // root): the `dev` script, and the React Query specs' setup.
  const port = process.env.PORT;
  if (!port) {
    throw new Error('PORT is not set: run the app with its `dev` script, which sets it');
  }
  await app.listen(port, () => {
    console.log(`Server is running on port ${port}`);
  });
}
void bootstrap();
