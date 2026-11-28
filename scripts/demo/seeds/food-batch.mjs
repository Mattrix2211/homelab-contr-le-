export default async ({ call, hid, pad }) => {
  const FH = `/food/${hid}/batch`;
  if ((await call("GET", FH, undefined, true)).json?.batches?.length > 0) return;
  const off = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
  await call("POST", FH, { name: "Chili con carne", location: "freezer", count: 6, preparedOn: off(-40) });
  await call("POST", FH, { name: "Soupe de légumes", location: "fridge", count: 3, preparedOn: off(-2) });
  await call("POST", FH, { name: "Lasagnes", location: "freezer", count: 4, preparedOn: off(-80) });
  await call("POST", FH, { name: "Curry de pois chiches", location: "fridge", count: 2, preparedOn: off(0) });
};
