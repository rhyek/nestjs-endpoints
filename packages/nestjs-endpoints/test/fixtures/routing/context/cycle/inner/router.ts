import outer from '../router';

// A subrouter that imports the router it is nested under, and has a subrouter of its own.
export default outer.subrouter({
  imports: [outer],
  providers: [{ provide: 'inner', useValue: true }],
});
