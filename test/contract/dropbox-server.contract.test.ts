import { TestServer } from "../dropbox-server/server-support";
import { describeProviderContract } from "./provider-contract";

describeProviderContract(
	"Dropbox over HTTP",
	async () => (await TestServer.start()).connect(),
	async (limitBytes) => {
		const server = await TestServer.start();
		return { provider: await server.connect("anna", limitBytes), largestBody: () => server.http.largestBody() };
	},
);
