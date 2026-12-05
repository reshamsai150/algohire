-- Fixed demo-only credentials. None of these ports are published.
CREATE ROLE gateway_user LOGIN PASSWORD 'fake_gateway_db';
CREATE ROLE payments_user LOGIN PASSWORD 'fake_payments_db';
CREATE ROLE ops_user LOGIN PASSWORD 'fake_ops_db';
CREATE ROLE evaluation_user LOGIN PASSWORD 'fake_eval_db';
CREATE DATABASE gateway OWNER gateway_user;
CREATE DATABASE payments OWNER payments_user;
CREATE DATABASE ops OWNER ops_user;
CREATE DATABASE evaluation OWNER evaluation_user;
REVOKE ALL ON DATABASE gateway FROM PUBLIC;
REVOKE ALL ON DATABASE payments FROM PUBLIC;
REVOKE ALL ON DATABASE ops FROM PUBLIC;
REVOKE ALL ON DATABASE evaluation FROM PUBLIC;
