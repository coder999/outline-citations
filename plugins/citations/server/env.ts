import { IsEmail, IsOptional } from "class-validator";
import { Environment } from "@server/env";
import environment from "@server/utils/environment";

class CitationsPluginEnvironment extends Environment {
  /**
   * A contact address sent with Crossref and PubMed searches, as both ask of
   * automated clients. Optional; without it, searches still work but get
   * less generous rate limits.
   */
  @IsOptional()
  @IsEmail()
  public CITATIONS_CONTACT_EMAIL = this.toOptionalString(
    environment.CITATIONS_CONTACT_EMAIL,
  );
}

export default new CitationsPluginEnvironment();
