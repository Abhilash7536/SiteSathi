export default {
  fetch() {
    return Response.json(
      {error:"Shared supervisor accounts require the SQLite deployment."},
      {status:503,headers:{"Cache-Control":"no-store"}}
    );
  }
};
