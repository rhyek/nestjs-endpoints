import { Module, type Type } from '@nestjs/common';
import { ApplicationConfig, ModulesContainer, NestFactory } from '@nestjs/core';
import { clientDocument, type OpenApiDocument } from '../src/codegen/document';
import { printedTagDescriptions } from '../src/codegen/hash';
import { collectDescriptors, type EndpointDescriptor } from '../src/descriptors';
import { mergeSharedSchemas, type SharedSchemas } from '../src/shared-schemas';

/** What a client of `endpoints` is generated from. */
export type ClientSource = {
  descriptors: EndpointDescriptor[];
  shared: SharedSchemas;
  /** The client's own document. */
  document: OpenApiDocument;
  /** The descriptions its wrapper writes above its namespaces. */
  tagDescriptions: Record<string, string>;
};

/**
 * The descriptors of an app that serves `endpoints`, created in preview mode as
 * `nestjs-endpoints generate` creates it, its shared schemas, and the document codegen builds of
 * them.
 */
export async function clientSourceOf(endpoints: Type[]): Promise<ClientSource> {
  @Module({ controllers: endpoints })
  class AppModule {}
  const context = await NestFactory.createApplicationContext(AppModule, {
    preview: true,
    logger: false,
  });
  try {
    const descriptors = collectDescriptors(
      context.get(ModulesContainer),
      context.get(ApplicationConfig),
    );
    const shared = mergeSharedSchemas(descriptors);
    return {
      descriptors,
      shared,
      document: clientDocument(descriptors, shared),
      tagDescriptions: printedTagDescriptions(descriptors),
    };
  } finally {
    await context.close();
  }
}

/** The document codegen builds of `descriptors`, as their only endpoints. */
export function documentOfDescriptors(descriptors: readonly EndpointDescriptor[]): OpenApiDocument {
  return clientDocument(descriptors, mergeSharedSchemas([...descriptors]));
}
