import {test} from "node:test";
import assert from "node:assert/strict";
import {destination, desks} from "../lib/cities";

test("city-specific intake never leaks across jurisdictions", () => {
  const graffiti=new URL(destination("Santa Ana","Graffiti").url);
  assert.equal(graffiti.hostname,"santaana.civitaapp.com");
  assert.equal(graffiti.searchParams.get("type"),"279");
  assert.equal(destination("Anaheim","Graffiti").url,desks.Anaheim.url);
  assert.equal(destination("Irvine","Streetlight").source,desks.Irvine.url);
  assert.equal(new URL(destination("Irvine","Streetlight").url).hostname,"www.sce.com");
  assert.equal(destination("Santa Ana","Streetlight").url,desks["Santa Ana"].url);
});
